import base64
import hashlib
import json
import os
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from shelter_core import OperationFailed

from shelter_zigbee.bridge import BASE_TOPIC
from shelter_zigbee.settings import ZigbeeSettings

MQTT = "mqtt"
Z2M = "z2m"
USER = "shelter"
LOCALHOST = "127.0.0.1"
MOSQUITTO_CONFIG = "mosquitto.conf"
PASSWORD_FILE = "mosquitto.passwd"
# In the unit's environment, so a changed config or password restarts Mosquitto.
SPEC_ENV = "SHELTER_MOSQUITTO_SPEC"
# Mosquitto's own format for a password file (`$7$`): PBKDF2-SHA512, as `mosquitto_passwd`
# writes it.
PBKDF2_ITERATIONS = 101
SALT_BYTES = 12

MOSQUITTO_MISSING = (
    "Mosquitto is not installed (looked for {}): install it (Fedora: sudo dnf install "
    "mosquitto; Raspberry Pi OS: sudo apt install mosquitto) and leave its own service off, "
    "or set the connection's Mosquitto program to where it is"
)
Z2M_MISSING = (
    "Zigbee2MQTT is not installed (looked for {}): install it as its guide says "
    "(https://www.zigbee2mqtt.io/guide/installation/01_linux.html), or set the connection's "
    "Zigbee2MQTT program to where it is"
)
NODE_MISSING = (
    "Node.js is not installed, and Zigbee2MQTT needs it (Fedora: sudo dnf install nodejs; "
    "Raspberry Pi OS: as Zigbee2MQTT's guide says)"
)

type Which = Callable[[str], str | None]


@dataclass(frozen=True, slots=True)
class Unit:
    argv: tuple[str, ...]
    env: dict[str, str]


def find_mosquitto(settings: ZigbeeSettings, which: Which) -> str:
    found = which(settings.mosquitto)
    if found is None:
        raise OperationFailed(MOSQUITTO_MISSING.format(settings.mosquitto))
    return found


def find_z2m(settings: ZigbeeSettings, which: Which) -> tuple[str, ...]:
    """Z2M's command: its program, or Node.js with the `index.js` of its folder."""
    folder = Path(settings.zigbee2mqtt).expanduser()
    # A name is looked up on PATH, never as a folder under the hub's working directory.
    if folder.is_absolute() and (folder / "index.js").is_file():
        node = which("node")
        if node is None:
            raise OperationFailed(NODE_MISSING)
        return (node, str(folder / "index.js"))
    found = which(settings.zigbee2mqtt)
    if found is None:
        raise OperationFailed(Z2M_MISSING.format(settings.zigbee2mqtt))
    return (found,)


def mosquitto_unit(
    settings: ZigbeeSettings, program: str, files: Path, data: Path, password: str
) -> Unit:
    """Writes its config and password file into `files`; it keeps retained messages in
    `data`."""
    store = data / "mosquitto"
    store.mkdir(parents=True, exist_ok=True)
    config = mosquitto_config(settings.mqtt_port, files / PASSWORD_FILE, store)
    write_private(files / MOSQUITTO_CONFIG, config)
    write_private(files / PASSWORD_FILE, password_line(USER, password, os.urandom(SALT_BYTES)))
    spec = hashlib.sha256(f"{config}\n{password}".encode()).hexdigest()[:16]
    return Unit((program, "-c", str(files / MOSQUITTO_CONFIG)), {SPEC_ENV: spec})


def mosquitto_config(port: int, password_file: Path, store: Path) -> str:
    return "\n".join(
        [
            "per_listener_settings false",
            f"listener {port} {LOCALHOST}",
            "allow_anonymous false",
            f"password_file {password_file}",
            "persistence true",
            f"persistence_location {store}/",
            "log_dest stdout",
            "",
        ]
    )


def password_line(user: str, password: str, salt: bytes) -> str:
    digest = hashlib.pbkdf2_hmac("sha512", password.encode(), salt, PBKDF2_ITERATIONS)
    encoded_salt = base64.b64encode(salt).decode()
    encoded_digest = base64.b64encode(digest).decode()
    return f"{user}:$7${PBKDF2_ITERATIONS}${encoded_salt}${encoded_digest}\n"


def z2m_unit(settings: ZigbeeSettings, command: tuple[str, ...], data: Path, password: str) -> Unit:
    """Z2M keeps its data in `data/z2m`: its database, the network key, the coordinator's
    backup."""
    folder = data / "z2m"
    folder.mkdir(parents=True, exist_ok=True)
    env = {
        "ZIGBEE2MQTT_DATA": str(folder),
        # Without it, a first start waits for a person in Z2M's own setup page.
        "Z2M_ONBOARD_NO_SERVER": "1",
        "ZIGBEE2MQTT_CONFIG_MQTT_SERVER": f"mqtt://{LOCALHOST}:{settings.mqtt_port}",
        "ZIGBEE2MQTT_CONFIG_MQTT_USER": USER,
        "ZIGBEE2MQTT_CONFIG_MQTT_PASSWORD": password,
        "ZIGBEE2MQTT_CONFIG_MQTT_BASE_TOPIC": BASE_TOPIC,
        "ZIGBEE2MQTT_CONFIG_SERIAL_PORT": settings.adapter_port,
        "ZIGBEE2MQTT_CONFIG_FRONTEND_ENABLED": "false",
        "ZIGBEE2MQTT_CONFIG_HOMEASSISTANT_ENABLED": "false",
        "ZIGBEE2MQTT_CONFIG_ADVANCED_LAST_SEEN": "ISO_8601",
        # The journal has its output; log files would grow the data folder and its backups.
        "ZIGBEE2MQTT_CONFIG_ADVANCED_LOG_OUTPUT": json.dumps(["console"]),
        "ZIGBEE2MQTT_CONFIG_AVAILABILITY_ENABLED": "true",
        # Retained, so a new session gets each device's last state.
        "ZIGBEE2MQTT_CONFIG_DEVICE_OPTIONS": json.dumps({"retain": True}),
    }
    if settings.adapter != "auto":
        env["ZIGBEE2MQTT_CONFIG_SERIAL_ADAPTER"] = settings.adapter
    # The network keeps its channel: given on a later start, a change would make Z2M form a
    # new network. Leaving it out changes the unit's spec once, so Z2M restarts once.
    if not (folder / "configuration.yaml").exists():
        env["ZIGBEE2MQTT_CONFIG_ADVANCED_CHANNEL"] = str(settings.channel)
    return Unit(command, env)


def write_private(path: Path, text: str) -> None:
    """Whole, and readable only by this user: a running Mosquitto may read it at any time."""
    if not path.parent.exists():
        path.parent.mkdir(parents=True)
        # mkdir's mode is masked by the umask.
        path.parent.chmod(0o700)
    partial = path.with_name(f".{path.name}.partial")
    fd = os.open(partial, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as file:
        file.write(text)
    partial.replace(path)
