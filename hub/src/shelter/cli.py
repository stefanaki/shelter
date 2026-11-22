"""The `shelter` command: run the hub, and manage a running one over its admin socket."""

import argparse
import asyncio
import contextlib
import getpass
import json
import logging
import os
import shutil
import sys
from datetime import datetime
from pathlib import Path
from typing import NoReturn

import httpx
import uvicorn
from pydantic import TypeAdapter, ValidationError
from shelter_core import ShelterError

from shelter import discovery, tailscale
from shelter.app import create_app
from shelter.backup import run_backup
from shelter.config import Config, Paths, load_config
from shelter.http import DEFAULT_TV_DIR, DEFAULT_WEB_DIR
from shelter.hub import Hub
from shelter.processes import CommandRunner, SystemdRunner, hub_key, run_command
from shelter.service import Service, unit_dir
from shelter.wire import ClientOut, PendingOut

# Seconds the CLI waits for the hub to answer.
_ADMIN_TIMEOUT = 30.0


def main(argv: list[str] | None = None, *, run: CommandRunner = run_command) -> None:
    """`run` runs `systemctl`, `systemd-run`, `loginctl` and `tailscale`."""
    args = _parser().parse_args(argv)
    paths = Paths.from_env(os.environ, Path.home())
    match args.cmd:
        case "serve":
            _serve(paths, args.host, args.port, run)
        case "typegen":
            # Only here: the corpus of forms, with its sample values, is not for `serve`.
            from shelter.typegen import all_schemas

            print(json.dumps(all_schemas(discovery.installed()), indent=2, sort_keys=True))
        case "backup":
            _backup(paths, args.to, args.keep, scheduled=args.scheduled)
        case "service":
            _service(paths, args, run)
        case _:
            _clients(paths, args)


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="shelter", description="Self-hosted home hub")
    sub = parser.add_subparsers(dest="cmd", required=True)

    serve = sub.add_parser("serve", help="run the hub")
    serve.add_argument("--host", help="default: [hub] host in config.toml")
    serve.add_argument("--port", type=int, help="default: [hub] port in config.toml")

    clients = sub.add_parser("clients", help="pairing requests and paired clients")
    csub = clients.add_subparsers(dest="clients_cmd", required=True)
    csub.add_parser("pending", help="pairing requests waiting for approval")
    approve = csub.add_parser("approve", help="approve the code a new device shows")
    approve.add_argument("code")
    approve.add_argument("--role", choices=["owner", "guest"], default="owner")
    approve.add_argument("--name", help="a name for the device (default: the one it sent)")
    deny = csub.add_parser("deny", help="deny a pairing code")
    deny.add_argument("code")
    csub.add_parser("list", help="paired clients")
    revoke = csub.add_parser("revoke", help="unpair a client (its id from `clients list`)")
    revoke.add_argument("client")

    backup = sub.add_parser("backup", help="back up the database and config.toml now")
    backup.add_argument("--to", type=Path, help="default: [backup] path in config.toml")
    backup.add_argument("--keep", type=_positive, help="default: [backup] keep in config.toml")
    backup.add_argument(
        "--scheduled", action="store_true", help="(the timer) exit quietly when backups are off"
    )

    service = sub.add_parser("service", help="run the hub as a systemd user service")
    ssub = service.add_subparsers(dest="service_cmd", required=True)
    install = ssub.add_parser("install", help="install and start the hub and the nightly backup")
    install.add_argument("--no-start", action="store_true", help="only write and enable the units")
    ssub.add_parser("uninstall", help="stop the hub and its processes, and remove the units")
    ssub.add_parser("tailscale", help="serve the hub on this machine's tailnet https URL")

    sub.add_parser("typegen", help="print the JSON Schemas the web's types are generated from")
    return parser


def _serve(paths: Paths, host: str | None, port: int | None, run: CommandRunner) -> None:
    logger = logging.getLogger("shelter")
    handler = logging.StreamHandler()
    handler.setFormatter(logging.Formatter("%(levelname)s:     [%(name)s] %(message)s"))
    logger.addHandler(handler)
    level = os.environ.get("SHELTER_LOG_LEVEL", "INFO").upper()
    if level not in logging.getLevelNamesMapping():
        _fail(f"SHELTER_LOG_LEVEL={level}: use DEBUG, INFO, WARNING or ERROR")
    logger.setLevel(level)
    config = _config(paths)
    # `off` keeps a test hub away from the user's systemd manager.
    match os.environ.get("SHELTER_PROCESSES", "systemd"):
        case "systemd":
            processes = SystemdRunner(run, hub=hub_key(paths.data_dir))
        case "off":
            processes = None
        case other:
            _fail(f"SHELTER_PROCESSES={other}: use systemd or off")
    hub = Hub(config=config, paths=paths, plugins=discovery.installed(), processes=processes)
    failed = False

    def stop() -> None:
        nonlocal failed
        failed = True
        server.should_exit = True

    server = uvicorn.Server(
        uvicorn.Config(
            create_app(hub, on_failure=stop),
            host=config.hub.host if host is None else host,
            port=config.hub.port if port is None else port,
        )
    )
    # As `uvicorn.run`: the server re-raises the signal that stopped it.
    with contextlib.suppress(KeyboardInterrupt):
        server.run()
    if failed:
        # Not 0, so systemd restarts the hub.
        _fail("the hub failed (see the log above)")


def _backup(paths: Paths, to: Path | None, keep: int | None, *, scheduled: bool) -> None:
    settings = _config(paths).backup
    dest = to or settings.path
    if dest is None:
        if scheduled:
            print("backups are off: [backup] path is not set in config.toml")
            return
        _fail("no backup folder: set [backup] path in config.toml, or pass --to")
    try:
        result = run_backup(paths, dest.expanduser(), keep or settings.keep, datetime.now())
    except ShelterError as err:
        _fail(str(err))
    except OSError as err:
        _fail(f"backup failed: {err}")
    print(f"{result.archive}  ({', '.join(result.files)})")
    for old in result.removed:
        print(f"removed {old.name}")


def _service(paths: Paths, args: argparse.Namespace, run: CommandRunner) -> None:
    service = Service(
        run,
        units_dir=unit_dir(os.environ, Path.home()),
        exe=_executable(),
        hub=hub_key(paths.data_dir),
        user=getpass.getuser(),
    )
    try:
        match args.service_cmd:
            case "install":
                for built in (DEFAULT_WEB_DIR, DEFAULT_TV_DIR):
                    if not (built / "index.html").is_file():
                        print(f"warning: no build in {built}: run `make build`")
                installed = asyncio.run(service.install(start=not args.no_start))
                for path in installed.written:
                    print(f"wrote {path}")
                print("status: systemctl --user status shelter")
                print("log:    journalctl --user -u shelter -f")
                if not installed.linger:
                    print(
                        "note: linger is off, so the hub stops at logout and starts only at "
                        "login. To run it from boot: loginctl enable-linger"
                    )
            case "uninstall":
                uninstalled = asyncio.run(service.uninstall())
                for path in uninstalled.removed:
                    print(f"removed {path}")
                for unit in uninstalled.stopped:
                    print(f"stopped {unit}")
            case "tailscale":
                port = _config(paths).hub.port
                url = asyncio.run(tailscale.serve(run, port))
                print(f"tailnet: {url} -> http://127.0.0.1:{port}")
                print(f'Set [hub] public_url = "{url}" in {paths.config_file}.')
                print("Then restart the hub: systemctl --user restart shelter")
            case _:
                _fail(f"unknown service command {args.service_cmd}")
    except ShelterError as err:
        _fail(str(err))


def _positive(value: str) -> int:
    number = int(value)
    if number < 1:
        raise argparse.ArgumentTypeError("must be 1 or more")
    return number


def _executable() -> Path:
    """The `shelter` script of the environment running this command."""
    exe = Path(sys.executable).parent / "shelter"
    if exe.exists():
        return exe
    found = shutil.which("shelter")
    if found is None:
        _fail("cannot find the `shelter` executable")
    return Path(found)


def _config(paths: Paths) -> Config:
    try:
        return load_config(paths.config_file)
    except ShelterError as err:
        _fail(str(err))


def _clients(paths: Paths, args: argparse.Namespace) -> None:
    match args.clients_cmd:
        case "pending":
            pending = _read(list[PendingOut], _admin(paths, "GET", "/pairing"))
            if not pending:
                print("No pairing requests. Open the hub in a browser on the new device.")
            for request in pending:
                print(f"{request.code}  {request.name}")
        case "approve":
            body = {"code": args.code, "role": args.role, "name": args.name}
            approved = _read(PendingOut, _admin(paths, "POST", "/pairing/approve", body))
            print(f"Approved {approved.name} as {args.role}. The device finishes pairing itself.")
        case "deny":
            _admin(paths, "POST", "/pairing/deny", {"code": args.code})
            print("Denied.")
        case "list":
            clients = _read(list[ClientOut], _admin(paths, "GET", "/clients"))
            if not clients:
                print("No paired clients.")
            for client in clients:
                print(f"{client.id}  {client.role:<6} {client.name}")
        case "revoke":
            _admin(paths, "POST", f"/clients/{args.client}/revoke")
            print("Revoked.")
        case _:
            _fail(f"unknown clients command {args.clients_cmd}")


def _admin(
    paths: Paths, method: str, path: str, body: dict[str, str | None] | None = None
) -> httpx.Response:
    socket = paths.admin_socket
    transport = httpx.HTTPTransport(uds=str(socket))
    try:
        with httpx.Client(transport=transport, base_url="http://hub", timeout=_ADMIN_TIMEOUT) as c:
            response = c.request(method, path, json=body)
    except httpx.TimeoutException:
        _fail(f"the hub did not answer in {_ADMIN_TIMEOUT:.0f} s")
    except httpx.TransportError:
        _fail(f"cannot reach the hub at {socket}. Is it running?")
    if response.is_error:
        _fail(_detail(response))
    return response


def _read[T](model: type[T], response: httpx.Response) -> T:
    try:
        return TypeAdapter(model).validate_json(response.content)
    except ValidationError as err:
        _fail(f"the hub sent an unexpected answer: {err}")


def _detail(response: httpx.Response) -> str:
    try:
        detail = response.json().get("detail")
    except ValueError:
        detail = None
    return detail if isinstance(detail, str) else f"{response.status_code} {response.text}"


def _fail(message: str) -> NoReturn:
    print(f"error: {message}", file=sys.stderr)
    raise SystemExit(1)
