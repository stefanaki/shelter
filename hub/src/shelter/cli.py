"""The `shelter` command: run the hub, and manage a running one over its admin socket."""

import argparse
import json
import logging
import os
import sys
from pathlib import Path
from typing import NoReturn

import httpx
import uvicorn
from pydantic import TypeAdapter, ValidationError
from shelter_core import ShelterError

from shelter import discovery
from shelter.app import create_app
from shelter.config import Paths, load_config
from shelter.hub import Hub
from shelter.processes import SystemdRunner, hub_key, run_command
from shelter.typegen import all_schemas
from shelter.wire import ClientOut, PendingOut

# Seconds the CLI waits for the hub to answer.
_ADMIN_TIMEOUT = 30.0


def main(argv: list[str] | None = None) -> None:
    args = _parser().parse_args(argv)
    paths = Paths.from_env(os.environ, Path.home())
    if args.cmd == "serve":
        _serve(paths, args.host, args.port)
        return
    if args.cmd == "typegen":
        print(json.dumps(all_schemas(discovery.installed()), indent=2, sort_keys=True))
        return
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

    sub.add_parser("typegen", help="print the JSON Schemas the web's types are generated from")
    return parser


def _serve(paths: Paths, host: str | None, port: int | None) -> None:
    logger = logging.getLogger("shelter")
    handler = logging.StreamHandler()
    handler.setFormatter(logging.Formatter("%(levelname)s:     [%(name)s] %(message)s"))
    logger.addHandler(handler)
    level = os.environ.get("SHELTER_LOG_LEVEL", "INFO").upper()
    if level not in logging.getLevelNamesMapping():
        _fail(f"SHELTER_LOG_LEVEL={level}: use DEBUG, INFO, WARNING or ERROR")
    logger.setLevel(level)
    try:
        config = load_config(paths.config_file)
    except ShelterError as err:
        _fail(str(err))
    # `off` keeps a test hub away from the user's systemd manager.
    match os.environ.get("SHELTER_PROCESSES", "systemd"):
        case "systemd":
            processes = SystemdRunner(run_command, hub=hub_key(paths.data_dir))
        case "off":
            processes = None
        case other:
            _fail(f"SHELTER_PROCESSES={other}: use systemd or off")
    hub = Hub(config=config, paths=paths, plugins=discovery.installed(), processes=processes)
    uvicorn.run(
        create_app(hub),
        host=config.hub.host if host is None else host,
        port=config.hub.port if port is None else port,
    )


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
