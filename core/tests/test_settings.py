from ipaddress import IPv4Address

import pytest
from pydantic import BaseModel, Field, ValidationError
from shelter_core import PluginContractError, Secret, Settings


class TapoSettings(Settings):
    username: Secret[str]
    password: Secret[str]
    token: Secret[str] | None = None
    hosts: list[IPv4Address] = Field(default_factory=list[IPv4Address])
    poll_seconds: int = Field(15, ge=5, le=300)


def tapo() -> TapoSettings:
    return TapoSettings.model_validate(
        {"username": "me@home", "password": "hunter2", "hosts": ["192.168.1.20"]}
    )


def test_secret_fields_are_found() -> None:
    assert TapoSettings.secret_fields() == frozenset({"username", "password", "token"})


def test_secret_value_is_readable() -> None:
    assert tapo().password.get_secret_value() == "hunter2"


def test_secrets_do_not_show_in_repr() -> None:
    assert "hunter2" not in repr(tapo())
    assert "hunter2" not in str(tapo())


def test_stored_form_keeps_secrets_and_round_trips() -> None:
    stored = tapo().stored()
    assert stored == {
        "username": "me@home",
        "password": "hunter2",
        "token": None,
        "hosts": ["192.168.1.20"],
        "poll_seconds": 15,
    }
    assert TapoSettings.model_validate(stored).stored() == stored


def test_public_form_leaves_out_secrets_and_names_those_set() -> None:
    public = tapo().public()
    assert public.values == {"hosts": ["192.168.1.20"], "poll_seconds": 15}
    assert public.secrets_set == frozenset({"username", "password"})


def test_form_schema_marks_secrets_write_only() -> None:
    schema = TapoSettings.model_json_schema()
    assert schema["properties"]["password"]["writeOnly"] is True


def test_unknown_field_is_refused() -> None:
    with pytest.raises(ValidationError):
        TapoSettings.model_validate({"username": "a", "password": "b", "pol_seconds": 5})


def test_constraints_apply() -> None:
    with pytest.raises(ValidationError):
        TapoSettings.model_validate({"username": "a", "password": "b", "poll_seconds": 1})


def test_nested_secret_is_refused() -> None:
    class Account(BaseModel):
        password: Secret[str]

    with pytest.raises(PluginContractError, match="accounts"):

        class Nested(Settings):  # pyright: ignore[reportUnusedClass]
            accounts: list[Account]


def test_secret_in_a_list_is_refused() -> None:
    with pytest.raises(PluginContractError, match="keys"):

        class Listed(Settings):  # pyright: ignore[reportUnusedClass]
            keys: list[Secret[str]]


def test_aliased_field_round_trips() -> None:
    class Aliased(Settings):
        api_key: Secret[str] = Field(alias="key")
        region_name: str = Field(alias="region")

    stored = Aliased.model_validate({"key": "k", "region": "eu"}).stored()
    assert stored == {"key": "k", "region": "eu"}
    assert Aliased.model_validate(stored).stored() == stored
    assert Aliased.model_validate(stored).public().secrets_set == frozenset({"key"})


def test_self_referential_model_is_allowed() -> None:
    class Node(BaseModel):
        kids: "list[Node]" = Field(default_factory=list["Node"])

    class Tree(Settings):
        root: Node

    stored = Tree.model_validate({"root": {"kids": [{}]}}).stored()
    assert stored == {"root": {"kids": [{"kids": []}]}}
