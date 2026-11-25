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
import time
from collections.abc import Callable, Sequence
from datetime import datetime
from pathlib import Path
from typing import NoReturn

import httpx
import uvicorn
from pydantic import JsonValue, TypeAdapter, ValidationError
from shelter_core import Plugin, ShelterError

from shelter import discovery, tailscale
from shelter.app import create_app
from shelter.backup import run_backup
from shelter.config import Config, Paths, load_config
from shelter.http import DEFAULT_TV_DIR, DEFAULT_WEB_DIR
from shelter.hub import Hub
from shelter.import_v2 import import_v2
from shelter.processes import CommandRunner, SystemdRunner, hub_key, run_command
from shelter.service import Service, unit_dir
from shelter.typegen import generated_files, plugin_types
from shelter.wire import CallMessage, ClientOut, PendingOut, ResultMessage

_ADMIN_TIMEOUT_S = 30.0


def main(
    argv: list[str] | None = None,
    *,
    run: CommandRunner = run_command,
    plugins: Callable[[], Sequence[Plugin]] = discovery.installed,
) -> None:
    """`run` runs `systemctl`, `systemd-run`, `loginctl` and `tailscale`. `plugins` gives
    the plugins `serve` runs and `typegen` reads."""
    args = _parser().parse_args(argv)
    paths = Paths.from_env(os.environ, Path.home())
    match args.cmd:
        case "serve":
            _serve(paths, args.host, args.port, run, plugins())
        case "backup":
            _backup(paths, args.to, args.keep, scheduled=args.scheduled)
        case "service":
            _service(paths, args, run)
        case "typegen":
            found = plugins()
            output = {"files": generated_files(found), "plugins": plugin_types(found)}
            print(json.dumps(output))
        case "import-v2":
            _import_v2(paths, plugins())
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

    sub.add_parser(
        "import-v2",
        help="once, with the hub stopped: move v2's agent, media, automation and notify "
        "settings and data into connections",
    )

    sub.add_parser(
        "typegen", help="print the schemas of the generated TypeScript types (`make typegen`)"
    )
    return parser


def _serve(
    paths: Paths, host: str | None, port: int | None, run: CommandRunner, plugins: Sequence[Plugin]
) -> None:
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
            runner = SystemdRunner(run, hub=hub_key(paths.data_dir))
        case "off":
            runner = None
        case other:
            _fail(f"SHELTER_PROCESSES={other}: use systemd or off")
    hub = Hub(config=config, paths=paths, plugins=plugins, runner=runner)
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


def _import_v2(paths: Paths, plugins: Sequence[Plugin]) -> None:
    try:
        imported = asyncio.run(import_v2(paths, plugins, time.time, say=print))
    except ShelterError as err:
        _fail(str(err))
    for row in imported.connections:
        print(f"added connection {row.id}" + ("" if row.enabled else " (disabled)"))
    for (connection, collection), count in sorted(imported.records.items()):
        print(f"copied {count} {collection} of {connection}")
    for line in imported.dropped:
        print(f"left out {line}")
    for line in imported.warnings:
        print(f"check {line}")
    print(f"The database as it was is {imported.backup}: keep it until v3 runs well.")
    if imported.sections:
        names = ", ".join(f"[{name}]" for name in imported.sections)
        print(f"Now remove {names} from {paths.config_file}: the hub refuses them.")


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
            pending = _read(list[PendingOut], _call(paths, "pairing.pending"))
            if not pending:
                print("No pairing requests. Open the hub in a browser on the new device.")
            for request in pending:
                print(f"{request.code}  {request.name}")
        case "approve":
            approve = {"code": args.code, "role": args.role, "name": args.name}
            approved = _read(PendingOut, _call(paths, "pairing.approve", approve))
            print(f"Approved {approved.name} as {args.role}. The device finishes pairing itself.")
        case "deny":
            _call(paths, "pairing.deny", {"code": args.code})
            print("Denied.")
        case "list":
            clients = _read(list[ClientOut], _call(paths, "clients.list"))
            if not clients:
                print("No paired clients.")
            for client in clients:
                print(f"{client.id}  {client.role:<6} {client.name}")
        case "revoke":
            _call(paths, "clients.revoke", {"id": args.client})
            print("Revoked.")
        case _:
            _fail(f"unknown clients command {args.clients_cmd}")


def _call(paths: Paths, op: str, args: dict[str, JsonValue] | None = None) -> JsonValue:
    """Run a kernel operation on the hub as its owner; its target is its namespace."""
    call = CallMessage(id=1, target=op.partition(".")[0], op=op, args=args or {})
    socket = paths.admin_socket
    transport = httpx.HTTPTransport(uds=str(socket))
    try:
        with httpx.Client(
            transport=transport, base_url="http://hub", timeout=_ADMIN_TIMEOUT_S
        ) as admin:
            response = admin.post("/call", json=call.model_dump(mode="json"))
    except httpx.TimeoutException:
        _fail(f"the hub did not answer in {_ADMIN_TIMEOUT_S:.0f} s")
    except httpx.TransportError:
        _fail(f"cannot reach the hub at {socket}. Is it running?")
    if response.is_error:
        _fail(f"the hub refused the call: {response.status_code} {response.text}")
    try:
        answer = response.json()
    except ValueError:
        _fail("the hub sent an unexpected answer")
    result = _read(ResultMessage, answer)
    if result.error is not None:
        _fail(result.error.message)
    return result.result


def _read[T](model: type[T], value: JsonValue) -> T:
    try:
        return TypeAdapter(model).validate_python(value)
    except ValidationError as err:
        _fail(f"the hub sent an unexpected answer: {err}")


def _fail(message: str) -> NoReturn:
    print(f"error: {message}", file=sys.stderr)
    raise SystemExit(1)
