"""The cutover (§10): a v2 home, written by the test, imported with the four plugins it adds
connections of, then run by a v3 hub. Each plugin reads what the import copied through its
own store."""

import time
from pathlib import Path

from assembled import hub_paths, make_hub
from shelter import discovery
from shelter.config import Paths
from shelter.db import Database, Stores
from shelter.import_v2 import import_v2
from shelter.import_v2.steps import ON_CONNECTION, ON_ENTITY
from shelter_agent import PLUGIN as AGENT
from shelter_agent.store import AgentStore
from shelter_automation import PLUGIN as AUTOMATION
from shelter_automation.store import AutomationStore
from shelter_core import Call
from shelter_media_plugin import PLUGIN as MEDIA
from shelter_notify import PLUGIN as NOTIFY
from shelter_notify.models import PushInfo
from shelter_notify.subscriptions import SubscriptionStore
from shelter_notify.webpush import b64d, b64e, private_key_from, raw_public
from supervision import until
from v2_home import HOME, VAPID_KEY, v2_config, v2_database

PLUGINS = [AGENT, AUTOMATION, MEDIA, NOTIFY]


async def imported(tmp_path: Path) -> Paths:
    paths = hub_paths(tmp_path)
    v2_database(paths.database, HOME)
    v2_config(paths.config_file)
    await import_v2(paths, PLUGINS, time.time)
    return paths


async def test_each_plugin_reads_what_the_import_copied(tmp_path: Path) -> None:
    paths = await imported(tmp_path)

    db = Database(paths.database)
    try:
        stores = Stores(db, time.time)
        automations = AutomationStore(stores.store("automation"))
        agent = AgentStore(stores.store("agent"), time.time)
        subscriptions = SubscriptionStore(stores.store("notify"))

        (evening,) = await automations.automations()
        last = await automations.last_run("evening")
        conversations = await agent.conversations(10)
        runs = await agent.session_runs("s1")
        facts = await agent.facts()
        pushes = await subscriptions.subscriptions("phone")
    finally:
        await db.close()

    assert evening.steps[0] == Call(target="tapo.lamp", op="tapo.light.set", args={"on": True})
    assert evening.triggers[0].model_dump()["entity"] == "media.living_room"
    assert last is not None
    assert (last.id, last.automation, last.steps[0].target) == (
        "r1",
        "automation.evening",
        "tapo.lamp",
    )
    assert [(c.id, c.title, c.runs) for c in conversations] == [("s1", "Lamp on", 2)]
    assert [run.id for run in runs] == ["a1", "a2"]
    assert [(step.target, step.op) for step in runs[0].steps] == [
        ("tapo.lamp", "tapo.light.set"),
        (None, "remember"),
    ]
    assert [(fact.id, fact.text, fact.run) for fact in facts] == [("7", "The cat is Rex", "a1")]
    assert [push.endpoint for push in pushes] == ["https://push.example/1"]


async def test_a_v3_hub_runs_every_imported_connection_with_v2s_settings(tmp_path: Path) -> None:
    paths = await imported(tmp_path)
    hub = make_hub(paths, PLUGINS)

    expected = {
        "tapo": "error",  # its plugin is not installed here
        "agent": "stopped",
        "automation": "running",
        "media": "running",
        "notify": "running",
    }

    async def settled() -> bool:
        return {info.id: info.status for info in await hub.supervisor.list()} == expected

    async with hub.running():
        await until(settled)
        connections = {info.id: info for info in await hub.supervisor.list()}

        assert hub.registry.info("automation.evening") is not None
        phone, _ = await hub.clients.create("Phone", "owner")
        push = await hub.supervisor.operations.call("notify", "notify.key", {}, phone.caller())

    # v2's key, so the browsers' subscriptions keep working.
    v2_key = private_key_from(b64d(VAPID_KEY)).public_key()
    assert push == PushInfo(public_key=b64e(raw_public(v2_key)), subscribed=0)
    # v2's [agent] enabled = false is the connection's enabled state.
    assert not connections["agent"].enabled
    assert connections["agent"].settings["model"] == "some/model"
    assert connections["media"].settings["allow_any_screen"] is True
    assert connections["automation"].settings["latitude"] == 37.98
    assert connections["notify"].settings["subject"] == "mailto:me@example.com"


def test_every_operation_a_step_becomes_is_one_of_the_installed_plugins() -> None:
    installed = {op for plugin in discovery.installed() for op in plugin.operations}
    targets = {*(row.op for row in ON_ENTITY.values()), *ON_CONNECTION, "media.player.play"}

    assert targets - installed == set()
