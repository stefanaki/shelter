"""The `automation` contract type: an automation's or a scene's state (§6.1, D14)."""

from shelter_core.automation import Automation


def test_automation_is_a_contract_type_with_a_bare_id() -> None:
    assert Automation.type_id("automation") == "automation"


def test_one_without_triggers_is_a_scene() -> None:
    assert Automation(triggers=0).scene
    assert not Automation(triggers=2).scene
