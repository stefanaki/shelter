import io
import logging
from collections.abc import Iterator

import pytest
from shelter import logs


@pytest.fixture
def stream() -> Iterator[io.StringIO]:
    root = logging.getLogger()
    level = root.level
    stream = io.StringIO()
    handler = logs.configure("INFO", stream)
    try:
        yield stream
    finally:
        root.removeHandler(handler)
        root.setLevel(level)


def test_every_package_of_ours_logs_at_the_hub_s_level(stream: io.StringIO) -> None:
    logging.getLogger("shelter_zigbee.status").info("Zigbee2MQTT: no adapter")
    logging.getLogger("shelter_core.errors").info("from core")
    logging.getLogger("shelter.plugins.tapo.home").info("from a connection")
    logging.getLogger("shelter_zigbee.status").debug("too fine")

    assert stream.getvalue().splitlines() == [
        "INFO:     [shelter_zigbee.status] Zigbee2MQTT: no adapter",
        "INFO:     [shelter_core.errors] from core",
        "INFO:     [shelter.plugins.tapo.home] from a connection",
    ]


def test_another_library_logs_its_warnings_alone(stream: io.StringIO) -> None:
    logging.getLogger("httpx").info("HTTP Request: GET http://192.0.2.1/")
    logging.getLogger("kasa.transports").warning("a device went away")

    assert stream.getvalue().splitlines() == ["WARNING:     [kasa.transports] a device went away"]
