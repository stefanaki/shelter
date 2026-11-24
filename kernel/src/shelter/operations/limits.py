"""The limits a target's state puts on a call: the values a `OneOf` parameter may take and
the range of a `Within` one (§4.2)."""

from collections.abc import Mapping

from shelter_core import InvalidArguments, Issue, OperationSpec, State


def check_limits(
    spec: OperationSpec, entity_id: str, state: State | None, kwargs: Mapping[str, object]
) -> None:
    """Raises `InvalidArguments`, with an issue at the parameter, for a value the entity does
    not offer or one outside its range. An entity without a state offers nothing."""
    op = spec.id
    for param, one_of in spec.one_of.items():
        value = kwargs[param]
        offered = () if state is None else one_of.allowed(state)
        if value is not None and value not in offered:
            message = f"{value!r} is not offered by {entity_id}"
            issue = Issue(
                (param,), "not_offered", message, {"entity": entity_id, "offered": list(offered)}
            )
            raise InvalidArguments(f"{op}: {param}={message}", [issue])
    for param, within in spec.within.items():
        value = kwargs[param]
        bounds = None if state is None else within.bounds(state)
        if bounds is None or not isinstance(value, int):
            continue
        if not bounds.min <= value <= bounds.max:
            raise InvalidArguments(
                f"{op}: {param}={value} is outside {bounds.min} to {bounds.max} for {entity_id}",
                [_outside(param, value, bounds.min, bounds.max)],
            )


def _outside(param: str, value: int, low: int, high: int) -> Issue:
    # Pydantic's own types, so a form says it as it says a bound the model sets.
    if value < low:
        message = f"Input should be greater than or equal to {low}"
        return Issue((param,), "greater_than_equal", message, {"ge": low})
    message = f"Input should be less than or equal to {high}"
    return Issue((param,), "less_than_equal", message, {"le": high})
