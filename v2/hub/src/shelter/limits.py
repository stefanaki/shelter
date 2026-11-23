"""The limits an entity puts on a call: the options it offers and its ranges (§5.2)."""

from collections.abc import Mapping

from shelter_core import Entity, InvalidArguments, Issue, OperationSpec


def check_limits(spec: OperationSpec, entity: Entity, kwargs: Mapping[str, object]) -> None:
    """Raises `InvalidArguments`, with an issue at the parameter, for a value the entity does
    not offer or one outside its range."""
    op = spec.id
    for param, key in spec.options.items():
        value, offered = kwargs[param], entity.options.get(key, ())
        if value is not None and value not in offered:
            message = f"{value!r} is not offered by {entity.id}"
            issue = Issue(
                (param,), "not_offered", message, {"entity": entity.id, "offered": list(offered)}
            )
            raise InvalidArguments(f"{op}: {param}={message}", [issue])
    for param, key in spec.ranges.items():
        value, bounds = kwargs[param], entity.ranges.get(key)
        if bounds is None or not isinstance(value, int):
            continue
        low, high = bounds
        if not low <= value <= high:
            raise InvalidArguments(
                f"{op}: {param}={value} is outside {low} to {high} for {entity.id}",
                [_outside(param, value, low, high)],
            )


def _outside(param: str, value: int, low: int, high: int) -> Issue:
    # Pydantic's own types, so a form says it as it says a bound the model sets.
    if value < low:
        message = f"Input should be greater than or equal to {low}"
        return Issue((param,), "greater_than_equal", message, {"ge": low})
    message = f"Input should be less than or equal to {high}"
    return Issue((param,), "less_than_equal", message, {"le": high})
