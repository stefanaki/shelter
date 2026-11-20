"""The Automations page (§4.5, §6.1): owners only; it holds the automations with triggers,
while scenes stay on home, where guests run them."""

from pathlib import Path
from typing import Any

from live import receive_until, synced
from test_automation import MORNING, hub, save, write


def automation_pages(message: dict[str, Any]) -> list[dict[str, Any]]:
    return [p for p in message["pages"] if p["connection"] == "automation"]


def entity_ids(message: dict[str, Any]) -> list[str]:
    return [e["id"] for e in message["entities"]]


async def test_owners_get_the_page_with_the_automations_that_have_triggers(
    tmp_path: Path,
) -> None:
    async with hub(tmp_path) as running:
        scene = await save(running, name="Movie", steps=[write("notes.shopping", "film")])
        timed = await save(
            running, name="Timed", triggers=[MORNING], steps=[write("notes.shopping", "x")]
        )
        owner, mine = await synced(running)
        guest, theirs = await synced(running, "guest")
        async with owner, guest:
            assert automation_pages(mine) == [
                {
                    "id": "automation.automations",
                    "connection": "automation",
                    "title": {"en": "Automations", "el": "Αυτοματισμοί"},
                    "icon": "automation",
                    "entities": [timed],
                    "queries": [
                        "automation.runs",
                        "automation.definition",
                        "automation.operations",
                    ],
                }
            ]
            assert automation_pages(theirs) == []
            assert scene in entity_ids(theirs)
            assert timed not in entity_ids(theirs)


async def test_a_scene_that_gets_a_trigger_moves_to_the_page(tmp_path: Path) -> None:
    async with hub(tmp_path) as running:
        scene = await save(running, name="Movie", steps=[write("notes.shopping", "film")])
        owner, mine = await synced(running)
        async with owner:
            assert automation_pages(mine)[0]["entities"] == []

            await save(
                running,
                name="Movie",
                automation=scene,
                triggers=[MORNING],
                steps=[write("notes.shopping", "film")],
            )

            while True:
                message = (await receive_until(owner, "connection", id="automation"))[-1]
                if automation_pages(message)[0]["entities"] == [scene]:
                    break
