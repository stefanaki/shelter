"""Type ids of entity types and events: `<package id>.<snake name>`, such as `tapo.light`."""

import re

from shelter_core.errors import PluginContractError

_NAME = re.compile(r"^[a-z][a-z0-9_]*$")
_WORD_START = re.compile(r"(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])")
_PACKAGE_PREFIX = "shelter_"


def type_id(cls: type, *, package: str | None, type_name: str | None) -> str:
    """`package` defaults to the one `cls` is defined in, `type_name` to its name in snake
    case."""
    package = package if package is not None else _package_of(cls)
    type_name = type_name if type_name is not None else _snake(cls.__name__)
    for kind, value in (("package", package), ("type name", type_name)):
        if not _NAME.match(value):
            raise PluginContractError(
                f"{cls.__name__}: {kind} {value!r} must match {_NAME.pattern}"
            )
    return f"{package}.{type_name}"


def _package_of(cls: type) -> str:
    top = cls.__module__.split(".")[0]
    if not top.startswith(_PACKAGE_PREFIX):
        raise PluginContractError(
            f"{cls.__name__}: give its package; module {cls.__module__} is not in a "
            f"{_PACKAGE_PREFIX}<package>"
        )
    return top.removeprefix(_PACKAGE_PREFIX)


def _snake(name: str) -> str:
    return _WORD_START.sub("_", name).lower()
