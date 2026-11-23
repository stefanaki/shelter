"""The JSON Schema of the wire models, the contract types and the plugins' entity types, for
the generated TypeScript types of the web and the TV app; and the SDK's corpus of forms.

`shelter typegen` prints {"files": {path: schema}}; `web/scripts/typegen.mjs` turns each schema
into a .ts file, and writes a `.json` path's value as it is. Paths are relative to the
repository root.
"""

from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Annotated, Any, Literal, cast

from pydantic import BaseModel, Field, RootModel
from pydantic.json_schema import models_json_schema
from shelter_core import Plugin, SeriesData, TableData, audio, automation, media, tv, video

from shelter import wire
from shelter.agent import Fact
from shelter.agent import wire as agent_wire
from shelter.automation.model import SavedAutomation
from shelter.automation.runs import Run
from shelter.automation.steps import StepOperation
from shelter.forms.corpus import CORPUS, corpus
from shelter.http import pairing
from shelter.notify import models as notify
from shelter.screen import messages as screen
from shelter.uis import UiLocator, find_ui

REPO = Path(__file__).resolve().parents[3]
SDK_TYPES = "web/sdk/src/api.gen.ts"
TV_TYPES = "webos/app/src/api.gen.ts"

type _Mode = Literal["validation", "serialization"]

# Pydantic gives every field a title; as TS they would become one alias per field.
_VERBATIM = {"default", "discriminator", "enum", "const", "examples"}
_TYPED = {"type", "$ref", "anyOf", "oneOf", "allOf", "enum", "const", "properties", "items"}


class HubMessage(RootModel[Annotated[wire.HubMessage, Field(discriminator="type")]]):
    """Every message the hub sends on the socket."""


class ClientMessage(RootModel[Annotated[wire.ClientMessage, Field(discriminator="type")]]):
    """Every message a client sends on the socket."""


class AgentMessage(RootModel[Annotated[agent_wire.AgentNotice, Field(discriminator="event")]]):
    """Every message the hub sends on the `agent` channel."""


class AgentRequest(RootModel[Annotated[agent_wire.AgentRequest, Field(discriminator="do")]]):
    """Every message a client sends on the `agent` channel."""


class MediaSort(RootModel[media.MediaSort]):
    """How `media.browse` orders a library or a folder."""


# Records the queries of plugins shipped with the hub return, for their UIs, by plugin id.
SHIPPED_RECORDS: Mapping[str, tuple[type[BaseModel], ...]] = {
    "automation": (Run, SavedAutomation, StepOperation)
}

# What a client receives is read as serialized; what it sends, as the hub validates it.
_MODELS: list[tuple[type[BaseModel], _Mode]] = [
    (HubMessage, "serialization"),
    (ClientMessage, "validation"),
    (wire.ConnectionAdminOut, "serialization"),
    (wire.PluginOut, "serialization"),
    (wire.SuggestionOut, "serialization"),
    (wire.OAuthStartOut, "serialization"),
    (wire.PairingNotice, "serialization"),
    (AgentMessage, "serialization"),
    (AgentRequest, "validation"),
    (agent_wire.ConversationOut, "serialization"),
    (agent_wire.ConversationDetailOut, "serialization"),
    (Fact, "serialization"),
    (pairing.PairStart, "validation"),
    (pairing.PairCheck, "validation"),
    (pairing.PairStartOut, "serialization"),
    (pairing.PairCheckOut, "serialization"),
    # The shell as a screen on the `screen` channel (§6.3).
    (screen.Hello, "validation"),
    (screen.Report, "validation"),
    (screen.Reply, "validation"),
    # The shell's push switch, on the `notify` plugin's routes.
    (notify.PushInfo, "serialization"),
    (notify.PushSubscriptionIn, "validation"),
    (notify.PushUnsubscribeIn, "validation"),
    (notify.PushTestIn, "validation"),
    (notify.PushSent, "serialization"),
    # Contract types' values, for any plugin UI that draws them.
    (tv.Television, "serialization"),
    (media.MediaSource, "serialization"),
    (media.MediaPlayer, "serialization"),
    (media.MediaPage, "serialization"),
    (media.MediaDetail, "serialization"),
    (media.MediaSection, "serialization"),
    (MediaSort, "validation"),
    (media.Stream, "serialization"),
    (audio.AudioOutput, "serialization"),
    (video.Video, "serialization"),
    (automation.Automation, "serialization"),
    # What a page's queries return, for the charts and tables of plugin UIs.
    (SeriesData, "serialization"),
    (TableData, "serialization"),
]


# The TV app's: the socket's hello and channels, pairing, and the `screen` channel (§6.3).
_TV_MODELS: list[tuple[type[BaseModel], _Mode]] = [
    (wire.HelloMsg, "serialization"),
    (wire.ChannelMsg, "serialization"),
    (pairing.PairStart, "validation"),
    (pairing.PairCheck, "validation"),
    (pairing.PairStartOut, "serialization"),
    (pairing.PairCheckOut, "serialization"),
    (media.Stream, "serialization"),
    (screen.Hello, "validation"),
    (screen.Report, "validation"),
    (screen.Reply, "validation"),
]


def all_schemas(plugins: Sequence[Plugin]) -> dict[str, Any]:
    files = {
        SDK_TYPES: api_schema(),
        TV_TYPES: tv_schema(),
        CORPUS: corpus(plugins).model_dump(mode="json"),
        **plugin_schemas(plugins),
    }
    return {"files": files}


def api_schema() -> dict[str, Any]:
    description = "Generated by `make typegen` from the hub's wire models. Do not edit."
    return _schema("ShelterApi", description, _MODELS)


def tv_schema() -> dict[str, Any]:
    description = "Generated by `make typegen` from the hub's wire models. Do not edit."
    return _schema("ShelterTvApi", description, _TV_MODELS)


def plugin_schemas(
    plugins: Sequence[Plugin], *, repo: Path = REPO, locate: UiLocator = find_ui
) -> dict[str, dict[str, Any]]:
    """Each plugin's own entity types (and `SHIPPED_RECORDS`), by the path of its UI's
    `src/types.gen.ts`, for the plugins whose UI sources are in the repository. As
    serialized: UIs read the values the hub sends, with every field."""
    out: dict[str, dict[str, Any]] = {}
    root = repo.resolve()
    for plugin in plugins:
        types = [*plugin.types, *SHIPPED_RECORDS.get(plugin.id, ())]
        ui = locate(plugin)
        if not types or ui is None or not (ui / "src").is_dir():
            continue
        ui = ui.resolve()
        if not ui.is_relative_to(root):
            continue
        description = f"Generated by `make typegen` from the {plugin.id} plugin's types."
        models: list[tuple[type[BaseModel], _Mode]] = [(t, "serialization") for t in types]
        path = (ui / "src" / "types.gen.ts").relative_to(root)
        out[path.as_posix()] = _schema(f"{_pascal(plugin.id)}Types", description, models)
    return out


def _pascal(plugin: str) -> str:
    return "".join(part.capitalize() for part in plugin.split("_"))


def _schema(
    title: str, description: str, models: Sequence[tuple[type[BaseModel], _Mode]]
) -> dict[str, Any]:
    _, schema = models_json_schema(models, ref_template="#/$defs/{model}")
    defs: dict[str, Any] = schema["$defs"]
    names = [model.__name__ for model, _ in models]
    if missing := [n for n in names if n not in defs]:
        # Pydantic renames a model whose schema differs between the two modes.
        raise RuntimeError(f"models without a plain definition: {missing}")
    return {
        "title": title,
        "description": description,
        "type": "object",
        "properties": {n: {"$ref": f"#/$defs/{n}"} for n in names},
        "required": names,
        "additionalProperties": False,
        "$defs": {name: _clean(d, top=True) for name, d in defs.items()},
    }


def _clean(node: Any, *, top: bool = False) -> Any:
    """A schema node without per-field titles, with untyped nodes (`JsonValue`) as `unknown`
    and a message's `type` required even where it has a default."""
    if isinstance(node, list):
        return [_clean(v) for v in cast(list[Any], node)]
    if not isinstance(node, dict):
        return node
    out: dict[str, Any] = {}
    for key, value in cast(dict[str, Any], node).items():
        if key == "title" and not top:
            continue
        if key in _VERBATIM:
            out[key] = value
        elif key in ("properties", "$defs"):
            out[key] = {k: _clean(v) for k, v in cast(dict[str, Any], value).items()}
        else:
            out[key] = _clean(value)
    if "const" in out.get("properties", {}).get("type", {}):
        required: list[str] = out.get("required", [])
        out["required"] = required if "type" in required else ["type", *required]
    if not out.keys() & _TYPED:
        out["tsType"] = "unknown"
    return out
