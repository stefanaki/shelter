from shelter_core import Plugin

from shelter_automation.connection import Automations
from shelter_automation.entities import Automation

PLUGIN = Plugin(
    "automation",
    "Automations",
    Automations,
    types=[Automation],
    guidance=(
        "An automation (automation.*) runs its steps when any of its triggers fires and all "
        "its conditions hold. Without triggers it is a scene: it runs only when asked, and "
        "guests may run it. Triggers: time {kind: time, at: HH:MM, days}, sun {kind: sun, "
        "event: sunrise|sunset, offset minutes}, state {kind: state, entity, field, was, "
        "to} or {kind: state, entity, field, above|below: number}, which fires when the "
        "number crosses the line, event {kind: event, entity, event: an event type id, "
        "match: {field: value}}. Conditions: state {kind: state, entity, field, op: "
        "is|is_not|above|below, value}, time {kind: time, after, before, days}, sun "
        "{kind: sun, sun: up|down}. A field is a key of the entity's state or of the event, "
        "or a dotted path into it (current.temperature, daily.0.precip_prob). "
        "Steps are {target, op, args} with an entity or connection id, an operation id and "
        "its arguments exactly as for its tool, or {delay: seconds} (up to 600 each, 1800 in "
        "all), run in order. A string argument may say what a trigger saw: {entity}, "
        "{old.<field>} and {new.<field>} for a state trigger, {event.<field>} for an event "
        "trigger (e.g. {new.latest.name}). An edit keeps `enabled` unless it is given. "
        "Making, changing or deleting one asks the person first; do it only when asked, and "
        "say in a sentence what it will do."
    ),
)
