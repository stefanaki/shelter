import base64
import hashlib
import re
from pathlib import Path

from shelter_core.forms import Suggestion
from shelter_zigbee.programs import mosquitto_config, password_line
from shelter_zigbee.settings import serial_ports


def test_the_password_file_has_mosquittos_pbkdf2_format() -> None:
    line = password_line("shelter", "s3cret", b"0123456789ab")

    found = re.fullmatch(r"shelter:\$7\$101\$([^$]+)\$([^$]+)\n", line)
    assert found is not None
    assert base64.b64decode(found[1]) == b"0123456789ab"
    expected = hashlib.pbkdf2_hmac("sha512", b"s3cret", b"0123456789ab", 101)
    assert base64.b64decode(found[2]) == expected


def test_the_broker_listens_on_localhost_only_and_asks_for_the_password() -> None:
    config = mosquitto_config(1884, Path("/run/z/mosquitto.passwd"), Path("/data/z/mosquitto"))

    assert config.splitlines() == [
        "per_listener_settings false",
        "listener 1884 127.0.0.1",
        "allow_anonymous false",
        "password_file /run/z/mosquitto.passwd",
        "persistence true",
        "persistence_location /data/z/mosquitto/",
        "log_dest stdout",
    ]


def test_serial_ports_are_suggested_by_their_stable_names(tmp_path: Path) -> None:
    by_id = tmp_path / "by-id"
    by_id.mkdir()
    (by_id / "usb-Itead_Sonoff_Zigbee_3.0_USB_Dongle_Plus_V2-if00").touch()

    assert serial_ports(by_id) == [
        Suggestion(
            str(by_id / "usb-Itead_Sonoff_Zigbee_3.0_USB_Dongle_Plus_V2-if00"),
            "usb-Itead_Sonoff_Zigbee_3.0_USB_Dongle_Plus_V2-if00",
        )
    ]
    assert serial_ports(tmp_path / "none") == []
