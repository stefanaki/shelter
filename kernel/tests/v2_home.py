"""A v2 home for the tests of `shelter import-v2`: a database of v2's schema and a
`config.toml` with v2's sections, written by the test. Never the real home's data."""

import json
import sqlite3
from collections.abc import Mapping, Sequence
from contextlib import closing
from pathlib import Path

V2_SCHEMA = Path(__file__).parent / "v2_schema.sql"

CONFIG = """
[hub]
port = 9000

[llm]
base_url = "https://llm.example/v1"
model = "some/model"
api_key = "sk-123"

[agent]
enabled = false
max_rounds = 5

[automation]
latitude = 37.98
longitude = 23.73
keep_days = 14

[streams]
api_port = 1985
encoder = "libx264"

[screen]
allow_any = true

[notify]
subject = "mailto:me@example.com"
"""


def v2_database(path: Path, sql: str = "") -> None:
    """A database as v2 left it at its last migration, with the rows `sql` inserts."""
    path.parent.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(path)) as connection:
        connection.executescript(V2_SCHEMA.read_text())
        connection.executescript(sql)


def v2_config(path: Path, text: str = CONFIG) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)


type Steps = Sequence[Mapping[str, object]]


def automation_row(id: str, steps: Steps, *, triggers: Steps = (), at: float = 1.0) -> str:
    values = (id, id.title(), 1, list(triggers), "[]", list(steps), at, at)
    return _insert("automations", values)


def automation_run_row(id: str, automation: str, steps: Steps, at: float) -> str:
    values = (id, automation, automation.title(), "manual", at, 0.5, "ok", list(steps))
    return _insert("automation_runs", values)


def _insert(table: str, values: tuple[object, ...]) -> str:
    def literal(value: object) -> str:
        if isinstance(value, str):
            return "'" + value.replace("'", "''") + "'"
        if isinstance(value, list | dict):
            return literal(json.dumps(value))
        return str(value)

    return f"INSERT INTO {table} VALUES ({', '.join(literal(v) for v in values)});\n"


# v2's push key, which every browser's subscription is bound to; made for the tests.
VAPID_KEY = "ABGrGXbZ0ymKgTA7gUb82yjr2Rjx9zYxewuV7VaPxGE"

# One of each of v2's plugin rows: a scene that turns a light on and waits, its run, a
# conversation of two requests with a step, a fact and a push subscription.
HOME = (
    """
    INSERT INTO connections VALUES
        ('tapo', 'tapo', 1, '{"email": "a@b.c", "password": "secret"}', '{}', 10.0, 10.0);
    INSERT INTO connection_kv VALUES ('streams', 'go2rtc_password', '"pw"');
    INSERT INTO clients VALUES ('phone', 'Phone', 'owner', 'hash-1', 1.0, 5.0, NULL);
    INSERT INTO agent_sessions VALUES ('s1', 'phone', 100.0, 130.0);
    INSERT INTO agent_sessions VALUES ('s2', 'phone', 200.0, 200.0);
    INSERT INTO agent_runs VALUES
        ('a1', 's1', 'phone', 'owner', 'm', 100.0, 2.0, 'ok', '', 0, 'Lamp on', 'Done.',
         '[{"role": "user", "content": "Lamp on"}]',
         '[{"call": "c1", "operation": "tapo.set_light", "args": {"light": "tapo.lamp", "on": true},
            "status": "ok", "duration": 0.2},
           {"call": "c2", "operation": "remember", "args": {"text": "x"}, "status": "ok"}]',
         '[{"entities": ["tapo.lamp"]}]', 10, 5);
    INSERT INTO agent_runs VALUES
        ('a2', 's1', 'phone', 'owner', 'm', 120.0, 1.0, 'error', 'boom', 1, 'Again', '',
         '[]', '[]', '[]', 3, 0);
    INSERT INTO agent_facts VALUES (7, 'The cat is Rex', 110.0, 'a1');
    INSERT INTO push_subscriptions VALUES
        ('hash-of-endpoint', 'phone', 'https://push.example/1', 'key', 'auth', 50.0);
    """
    + f"INSERT INTO connection_kv VALUES ('notify', 'vapid_key', '\"{VAPID_KEY}\"');\n"
    + automation_row(
        "evening",
        [{"op": "tapo.set_light", "args": {"light": "tapo.lamp", "on": True}}, {"delay": 5}],
        triggers=[{"kind": "state", "entity": "screen.living_room", "field": "playing"}],
    )
    + automation_run_row(
        "r1",
        "evening",
        [
            {
                "op": "tapo.set_light",
                "args": {"light": "tapo.lamp", "on": True},
                "ok": True,
                "duration": 0.1,
            },
            {"delay": 5, "ok": True, "duration": 5.0},
        ],
        60.0,
    )
)
