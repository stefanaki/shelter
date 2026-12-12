import asyncio
import json
from collections.abc import AsyncIterator
from pathlib import Path

import pytest
from agent_home import (
    ALIEN,
    WEEK,
    Home,
    LightState,
    Person,
    Rig,
    Sky,
    ask,
    forecast,
    serve,
)
from scripted_model import calls, say
from shelter_agent import PLUGIN, steps
from shelter_agent.agent import NO_MODEL
from shelter_agent.connection import Assistant
from shelter_agent.messages import Message, SystemMessage, ToolMessage, UserMessage
from shelter_core import ConnectionUnavailable, PermissionDenied
from shelter_media import PlayerState
from supervision import supervising


@pytest.fixture
async def home(tmp_path: Path) -> AsyncIterator[Rig]:
    async with serve(tmp_path) as rig:
        yield rig


async def test_a_request_runs_media_and_a_plugin_s_own_operation(home: Rig) -> None:
    home.model.add(
        calls(("media_library_search", {"target": "cinema.library", "query": "Alien"})),
        calls(
            ("media_player_play", {"target": "cinema.tv", "item": ALIEN.id}),
            ("home_light_set", {"target": "home.living", "brightness": 25}),
        ),
        say("Playing Alien with the lights dimmed."),
    )
    person = Person()

    run = await home.agent.run(ask("play a movie and dim the lights"), person)

    first = home.model.tools(0)
    assert {"media_player_play", "media_library_search", "home_light_set", "show"} <= set(first)
    assert "remember" in first
    assert "Lights are dimmable." in home.model.system(0)
    assert "- home (Home)" in home.model.system(0)
    assert "- agent (" not in home.model.system(0)
    # The tools and the system prompt stay the same, so the prefix stays cacheable.
    assert home.model.tools(2) == first
    assert home.model.system(2) == home.model.system(0)
    assert home.value("cinema.tv") == PlayerState(state="playing", item=ALIEN)
    assert home.value("home.living") == LightState(on=True, brightness=25)
    snapshot = home.model.sent[2][0][-1].content
    assert '- cinema.tv: {"state":"playing","title":"Alien"}' in snapshot
    assert '- home.living: {"on":true,"brightness":25}' in snapshot
    assert run.outcome == "ok"
    assert run.reply == "Playing Alien with the lights dimmed."
    assert [(s.target, s.op, s.args, s.status) for s in run.steps] == [
        ("cinema.library", "media.library.search", {"query": "Alien"}, "ok"),
        ("cinema.tv", "media.player.play", {"item": ALIEN.id}, "ok"),
        ("home.living", "home.light.set", {"brightness": 25}, "ok"),
    ]
    kinds = [e.event for e in person.events]
    assert (kinds[0], kinds[-1]) == ("started", "done")
    assert "text" in kinds
    saved = await home.store.session_runs(run.session)
    assert [r.id for r in saved] == [run.id]
    assert saved[0].steps == run.steps

    home.model.add(say("Done."))
    again = await home.agent.run(ask("a bit brighter"), person)

    assert again.session == run.session
    assert "play a movie and dim the lights" in [
        m.content for m in home.model.sent[3][0] if m.role == "user"
    ]


async def test_a_tool_takes_its_target_first_from_what_it_may_target_now(home: Rig) -> None:
    home.model.add(say("Hi."))

    await home.agent.run(ask("hello"), Person())

    light = home.model.tool(0, "home_light_set").parameters
    reboot = home.model.tool(0, "home_reboot").parameters
    for parameters in (light, reboot):
        properties = parameters["properties"]
        assert isinstance(properties, dict)
        assert next(iter(properties)) == "target"
        required = parameters["required"]
        assert isinstance(required, list) and required[0] == "target"
        assert "x-shelter-targets" not in parameters
        assert "title" not in json.dumps(parameters)
    assert json.loads(json.dumps(light))["properties"]["target"]["enum"] == [
        "home.bedroom",
        "home.living",
    ]
    assert json.loads(json.dumps(reboot))["properties"]["target"]["enum"] == ["home"]


async def test_an_operation_that_asks_first_waits_for_the_person(home: Rig) -> None:
    home.model.add(
        calls(("home_reboot", {"target": "home", "light": "home.nowhere"})),
        calls(("home_reboot", {"target": "home", "light": "home.living"})),
        say("Declined."),
        calls(("home_reboot", {"target": "home", "light": "home.living"})),
        say("Rebooted."),
    )
    connection = home.hub.running("home", Home)
    declining = Person.answering(False)

    denied = await home.agent.run(ask("reboot the light"), declining)

    assert connection.reboots == 0
    assert [s.status for s in denied.steps] == ["failed", "denied"]
    confirms = [e for e in declining.events if e.event == "confirm"]
    assert [(e.target, e.op, e.args) for e in confirms] == [
        ("home", "home.reboot", {"light": "home.living"})
    ]
    assert confirms[0].description == "Restart a light."

    approved = await home.agent.run(ask("reboot it, really"), Person.answering(True))

    assert connection.reboots == 1
    assert approved.steps[-1].status == "ok"
    assert approved.steps[-1].result == '"rebooted"'


async def test_a_confirmed_operation_runs_only_after_the_person_s_answer(home: Rig) -> None:
    home.model.add(calls(("home_reboot", {"target": "home", "light": "home.living"})), say("Ok."))
    connection = home.hub.running("home", Home)
    person = Person()

    async with asyncio.TaskGroup() as tasks:
        run = tasks.create_task(home.agent.run(ask("reboot the light"), person))
        await person.until_asked()
        await asyncio.sleep(0.05)
        assert connection.reboots == 0
        assert not any(e.event == "step" and e.status == "running" for e in person.events)

        person.answers.put_nowait(True)

    assert connection.reboots == 1
    assert run.result().steps[-1].status == "ok"


async def test_a_confirmation_without_an_answer_in_time_is_declined(
    home: Rig, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(steps, "CONFIRM_TIMEOUT", 0.05)
    home.model.add(calls(("home_reboot", {"target": "home", "light": "home.living"})), say("Ok."))

    run = await home.agent.run(ask("reboot the light"), Person())

    assert [s.status for s in run.steps] == ["denied"]
    assert home.hub.running("home", Home).reboots == 0


async def test_a_guest_sees_and_shows_only_what_guests_may_see(tmp_path: Path) -> None:
    async with serve(tmp_path, guests=True) as home:
        home.model.add(
            calls(("show", {"entities": ["home.bedroom"]})),
            calls(("show", {"entities": ["home.living", "home.bedroom"]})),
            calls(("home_light_set", {"target": "home.bedroom", "brightness": 10})),
            say("Here."),
        )
        person = Person()

        run = await home.agent.run(ask("show me the lights", role="guest"), person)

        system = home.model.system(0)
        assert "home.living" in system
        assert "home.bedroom" not in system
        snapshot = home.model.sent[0][0][-1]
        assert is_snapshot(snapshot)
        assert "home.living" in snapshot.content
        assert "home.bedroom" not in snapshot.content
        tools = home.model.tools(0)
        assert "home_light_set" in tools
        assert "home_reboot" not in tools
        assert "remember" not in tools
        assert "home.bedroom" not in json.dumps(home.model.tool(0, "home_light_set").parameters)
        assert [s.status for s in run.steps] == ["failed", "ok", "failed"]
        assert home.value("home.bedroom") == LightState(on=False)
        assert [s.entities for s in run.shown] == [["home.living"]]
        assert [e.entities for e in person.events if e.event == "show"] == [["home.living"]]


async def test_guests_are_refused_while_the_agent_is_for_owners(home: Rig) -> None:
    with pytest.raises(PermissionDenied):
        await home.agent.run(ask("hello", role="guest"), Person())


async def test_a_client_runs_one_request_at_a_time(home: Rig) -> None:
    home.model.add(calls(("home_reboot", {"target": "home", "light": "home.living"})))
    person = Person()
    async with asyncio.TaskGroup() as tasks:
        first = tasks.create_task(home.agent.run(ask("reboot"), person))
        await person.until_asked()
        with pytest.raises(ConnectionUnavailable):
            await home.agent.run(ask("again"), Person())
        first.cancel()
    saved = await home.store.run(person.events[-1].run)
    assert saved is not None and saved.outcome == "cancelled"


async def test_it_remembers_and_forgets_a_fact(home: Rig) -> None:
    home.model.add(
        calls(("remember", {"fact": "x" * 301})),
        calls(("remember", {"fact": "The person likes the lights dim."})),
        say("Noted."),
    )
    run = await home.agent.run(ask("remember that I like it dim"), Person())

    facts = await home.store.facts()
    assert [f.text for f in facts] == ["The person likes the lights dim."]
    assert facts[0].run == run.id
    assert [s.status for s in run.steps] == ["failed", "ok"]

    home.model.add(calls(("forget", {"fact": facts[0].id})), say("Forgotten."))
    await home.agent.run(ask("forget that"), Person())

    assert "The person likes the lights dim." in home.model.system(3)
    assert await home.store.facts() == []


async def test_a_disabled_agent_connection_does_not_run(tmp_path: Path) -> None:
    async with serve(tmp_path, guests=True) as home:
        await home.hub.supervisor.set_enabled("agent", False)
        await home.hub.until_status("agent", "stopped")

        assert home.hub.supervisor.running("agent") is None


async def test_without_a_model_it_says_so_and_refuses_requests(tmp_path: Path) -> None:
    async with supervising(tmp_path, [PLUGIN]) as hub:
        assistant = await hub.start("agent", "agent", Assistant)

        health = await hub.until_health("agent", lambda h: h.problem is not None)

        assert health.problem == NO_MODEL
        with pytest.raises(ConnectionUnavailable, match="no model"):
            await assistant.agent.run(ask("hello"), Person())


async def test_requests_stop_at_the_daily_limit(tmp_path: Path) -> None:
    async with serve(tmp_path, daily_runs=1) as home:
        home.model.add(say("Hi."))
        await home.agent.run(ask("hello"), Person())
        with pytest.raises(ConnectionUnavailable, match="daily limit"):
            await home.agent.run(ask("hello again"), Person())


async def test_tools_follow_the_entities_a_connection_adds(home: Rig) -> None:
    home.model.add(say("Hi."), say("Hi."))
    await home.agent.run(ask("hello"), Person())
    connection = home.hub.running("home", Home)
    connection.remove("living")
    connection.remove("bedroom")
    await home.agent.run(ask("hello again"), Person())

    assert "home_light_set" in home.model.tools(0)
    assert "home_light_set" not in home.model.tools(1)


async def test_a_run_cancelled_again_while_it_saves_is_saved_before_it_ends(home: Rig) -> None:
    home.model.add(calls(("home_reboot", {"target": "home", "light": "home.living"})))
    person = Person()
    async with asyncio.TaskGroup() as tasks:
        run = tasks.create_task(home.agent.run(ask("reboot"), person))
        await person.until_asked()
        run.cancel()
        await asyncio.sleep(0)
        # As a closed socket's run is cancelled again when the hub stops.
        run.cancel()
        await asyncio.wait([run])

    assert run.cancelled()
    assert [(e.event, e.outcome) for e in person.events[-1:]] == [("done", "cancelled")]
    saved = await home.store.run(person.events[-1].run)
    assert saved is not None and saved.outcome == "cancelled"


def is_snapshot(message: Message) -> bool:
    return isinstance(message, UserMessage) and message.content.startswith("Home right now")


def tool_results(messages: list[Message]) -> list[str]:
    return [m.content for m in messages if isinstance(m, ToolMessage)]


async def test_state_returns_a_full_value_and_refuses_what_the_role_may_not_see(
    tmp_path: Path,
) -> None:
    async with serve(tmp_path, guests=True) as home:
        home.model.add(
            calls(("state", {"entities": ["weather.home", "home.living", "nowhere.x"]})),
            say("It will rain at 15:00, about 2.5 mm."),
            calls(("state", {"entities": ["weather.home"]})),
            calls(("state", {"entities": ["weather.home", "home.living"]})),
            say("I can't see the forecast."),
        )

        run = await home.agent.run(ask("will it rain at 15:00?"), Person())

        assert "weather.home" in home.model.system(0)
        result = json.loads(tool_results(home.model.sent[1][0])[-1])
        assert result["states"][0]["id"] == "weather.home"
        assert result["states"][0]["status"] == "live"
        hours = result["states"][0]["value"]["hourly"]
        assert {"time": "2026-11-21T15:00", "precip_mm": 2.5} in hours
        assert len(hours) == 24
        assert result["states"][1] == {
            "id": "home.living",
            "status": "live",
            "value": {"on": True, "brightness": 100},
        }
        assert result["states"][2]["error"] == "not_found"
        assert run.reply == "It will rain at 15:00, about 2.5 mm."

        guest = await home.agent.run(ask("will it rain?", role="guest"), Person())

        assert "weather.home" not in home.model.system(2)
        assert [s.status for s in guest.steps] == ["failed", "ok"]
        refused, partial = tool_results(home.model.sent[4][0])[-2:]
        assert json.loads(refused) == {
            "error": "not_found",
            "message": "no entity weather.home",
        }
        assert [e.get("error") for e in json.loads(partial)["states"]] == ["not_found", None]


async def test_state_cuts_a_long_value_by_whole_items_of_its_longest_list(home: Rig) -> None:
    home.hub.running("weather", Sky).entities["home"].state = forecast(400)
    home.model.add(calls(("state", {"entities": ["weather.home"]})), say("Wet."))

    await home.agent.run(ask("the whole forecast"), Person())

    text = tool_results(home.model.sent[1][0])[-1]
    (entry,) = json.loads(text)["states"]
    full = forecast(400).model_dump(mode="json")
    # The days stay whole: the hours, the longest list, give way, a whole hour at a time.
    assert entry["value"]["daily"] == full["daily"]
    kept = entry["value"]["hourly"]
    assert 0 < len(kept) < 400
    assert kept == full["hourly"][: len(kept)]
    assert entry["note"] == f"value cut: hourly has the first {len(kept)} of 400 items"
    assert len(json.dumps(entry["value"], separators=(",", ":"))) <= steps.MAX_VALUE_CHARS


async def test_state_reads_a_week_s_forecast_whole_and_shows_its_card(home: Rig) -> None:
    home.model.add(
        calls(("state", {"entities": ["weather.home"]})),
        calls(("show", {"entities": ["weather.home", "home.living"]})),
        say("Dry all week."),
    )
    person = Person()

    run = await home.agent.run(ask("the week's weather"), person)

    (entry,) = json.loads(tool_results(home.model.sent[1][0])[-1])["states"]
    assert "note" not in entry
    assert len(entry["value"]["daily"]) == WEEK
    assert len(entry["value"]["hourly"]) == 24
    # What the agent read comes with its card; showing it again adds only what is new.
    assert [s.entities for s in run.shown] == [["weather.home"], ["home.living"]]
    assert [e.entities for e in person.events if e.event == "show"] == [
        ["weather.home"],
        ["home.living"],
    ]


async def test_the_snapshot_comes_last_and_the_prefix_before_it_stays(home: Rig) -> None:
    home.model.add(
        calls(("media_player_control", {"target": "cinema.tv", "command": "pause"})),
        say("Paused."),
        say("Still paused."),
    )

    run = await home.agent.run(ask("pause"), Person())
    await home.agent.run(ask("is it paused?"), Person())

    first, second, third = (sent for sent, _ in home.model.sent)
    assert isinstance(first[0], SystemMessage)
    assert 'cinema.tv "TV" [cinema.player]' in first[0].content
    assert [m.role for m in first] == ["system", "user", "user"]
    assert all(is_snapshot(m[-1]) for m in (first, second, third))
    assert sum(is_snapshot(m) for m in second) == 1
    assert second[: len(first) - 1] == first[:-1]
    assert [m.role for m in second[len(first) - 1 : -1]] == ["assistant", "tool"]
    assert not any(is_snapshot(m) for m in run.messages)
    # The next request: the system prompt, the first run as history, the new request.
    assert third[0] == first[0]
    assert third[1:-2] == run.messages
    assert third[-2] == UserMessage(content="is it paused?")
    # The cache points: the system prompt, and the conversation through the request.
    assert home.model.cache_points == [(0, 1), (0, 1), (0, len(third) - 2)]
