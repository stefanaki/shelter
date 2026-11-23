"""The corpus of forms for the SDK's tests: each shipped plugin's settings and each edge-case
model, with its form spec and valid stored values. `make typegen` writes it (§4.1)."""

from collections.abc import Mapping, Sequence

from pydantic import BaseModel, ConfigDict, JsonValue
from shelter_core import Plugin

from shelter.forms.cases import CASES
from shelter.forms.compile import form_of
from shelter.forms.spec import FormSpec

CORPUS = "web/sdk/src/forms/corpus.gen.json"

type _Values = tuple[dict[str, JsonValue], ...]

# A self-signed test CA: K8s checks that its `ca_cert` is one.
_CA = """-----BEGIN CERTIFICATE-----
MIIBezCCASGgAwIBAgIUIddwM4vKvcToFlPapFvrD62iwlswCgYIKoZIzj0EAwIw
EjEQMA4GA1UEAwwHdGVzdC1jYTAgFw0yNjExMjAwNDMwMDRaGA8yMTI2MTAyNzA0
MzAwNFowEjEQMA4GA1UEAwwHdGVzdC1jYTBZMBMGByqGSM49AgEGCCqGSM49AwEH
A0IABD98LXgwSyKlgClwTLCVHkPjrEBMyXa7cG+woP4jdIg9TJ1Dyzeolmt1FfR4
hSOU5SGFK05UynO21vGIUIjdqaKjUzBRMB0GA1UdDgQWBBT/xjnL4c9jea0NVq+D
o0hLTJU6FzAfBgNVHSMEGDAWgBT/xjnL4c9jea0NVq+Do0hLTJU6FzAPBgNVHRMB
Af8EBTADAQH/MAoGCCqGSM49BAMCA0gAMEUCID4gGyHhiTi+8B3O7owEXP0q+Lt+
osYtAzozkx5todd/AiEAr56OSGAx5dB05mdNuA8DImn5mf+S5mrJ6PT/4nqgl+8=
-----END CERTIFICATE-----
"""

# Stored settings of the plugins shipped with the hub, secrets included: the least a form
# takes, then every field set.
SHIPPED_VALUES: Mapping[str, _Values] = {
    "automation": ({}, {"latitude": 37.98, "longitude": 23.73, "keep_days": 14}),
    "jellyfin": (
        {"url": "http://10.0.0.5:8096", "password": "hunter2"},
        {
            "url": "https://media.home",
            "username": "living_room",
            "password": "hunter2",
            "name": "Films",
        },
    ),
    "k8s": (
        {"server": "https://10.42.0.232:6443", "token": "eyJhbGciOi"},
        {
            "server": "https://10.42.0.232:6443",
            "token": "eyJhbGciOi",
            "ca_cert": _CA,
            "prometheus": "monitoring/prometheus:9090",
            "alertmanager": "monitoring/alertmanager:9093",
            "poll_seconds": 60,
            "alerts_poll_seconds": 30,
            "ignore_alerts": [],
        },
    ),
    "lgtv": (
        {"host": "10.0.0.20"},
        {
            "host": "10.0.0.20",
            "mac": "AA:BB:CC:DD:EE:FF",
            "name": "Living room",
            "client_key": "0f3c9a",
            "devmode_token": "d3v",
        },
    ),
    "news": (
        {"groups": [{"name": "World", "feeds": [{"url": "https://example.org/world.rss"}]}]},
        {
            "groups": [
                {
                    "name": "World",
                    "feeds": [
                        {"url": "https://example.org/world.rss", "name": "Example"},
                        {"url": "https://example.net/feed"},
                    ],
                },
                {"name": "Tech", "feeds": [{"url": "https://example.com/tech.xml"}]},
            ],
            "poll_seconds": 1800,
            "max_items": 20,
        },
    ),
    "notify": ({}, {"subject": "mailto:owner@example.org"}),
    "pipewire": (
        {"outputs": [{"id": "speakers", "name": "Speakers", "sink": "alsa_output.usb"}]},
        {
            "outputs": [
                {"id": "speakers", "name": "Speakers", "sink": "alsa_output.pci-0000_00_1f.3"},
                {"id": "headset", "name": "Headset", "bluetooth": "AA:BB:CC:DD:EE:FF"},
            ],
            "players": ["spotify.pc"],
            "poll_seconds": 5,
        },
    ),
    "screen": ({}, {"allow_any": True}),
    "spotify": (
        {"client_id": "4f1c2b"},
        {
            "client_id": "4f1c2b",
            "refresh_token": "AQD",
            "name": "Music",
            "players": [
                {"id": "pc", "name": "PC"},
                {
                    "id": "den",
                    "name": "Den",
                    "data_dir": "/home/me/.local/share/soloist-den",
                    "pipewire_device": "alsa_output.usb",
                },
            ],
            "soloist_api_key": "k3y",
            "soloist_binary": "/usr/local/bin/soloist",
            "other_devices": False,
            "ignore": ["Kitchen"],
        },
    ),
    "streams": (
        {},
        {
            "go2rtc": "/usr/bin/go2rtc",
            "api_port": 1985,
            "rtsp_port": 8555,
            "webrtc_port": 8556,
            "interfaces": ["eth0"],
            "candidates": ["10.0.0.5:8556"],
            "encoder": "libx264",
        },
    ),
    "tapo": (
        {"username": "me@example.org", "password": "hunter2"},
        {
            "username": "me@example.org",
            "password": "hunter2",
            "hosts": ["10.0.0.31", "10.0.0.32"],
            "poll_seconds": 30,
            "rediscover_seconds": 600,
        },
    ),
    "weather": (
        {"latitude": 37.98, "longitude": 23.73},
        {
            "name": "Athens",
            "latitude": 37.98,
            "longitude": 23.73,
            "timezone": "Europe/Athens",
            "temperature_unit": "fahrenheit",
            "poll_minutes": 30,
            "alert_hours": 12,
        },
    ),
    "webcam": (
        {},
        {
            "name": "Door",
            "device": "/dev/v4l/by-path/usb-0:1:1.0-video-index0",
            "width": 640,
            "height": 480,
            "fps": 15,
            "audio": False,
            "guests": True,
        },
    ),
}


class _Corpus(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class CorpusForm(_Corpus):
    form: FormSpec
    values: list[dict[str, JsonValue]]


class Corpus(_Corpus):
    description: str = "Generated by `make typegen` from the hub's forms. Do not edit."
    # By plugin id.
    plugins: dict[str, CorpusForm]
    # By model name.
    cases: dict[str, CorpusForm]


def corpus(plugins: Sequence[Plugin]) -> Corpus:
    """The corpus of the shipped plugins among `plugins` and of the edge-case models. Raises
    `ValidationError` when a stored value does not fit its model."""
    shipped = sorted((p for p in plugins if p.id in SHIPPED_VALUES), key=lambda p: p.id)
    return Corpus(
        plugins={p.id: _form(p.settings, SHIPPED_VALUES[p.id]) for p in shipped},
        cases={case.model.__name__: _form(case.model, case.values) for case in CASES},
    )


def _form(model: type[BaseModel], values: _Values) -> CorpusForm:
    for value in values:
        model.model_validate(value)
    return CorpusForm(form=form_of(model), values=list(values))
