"""The `automation` contract type: an automation's or a scene's state (§6.1, D14)."""

from shelter_core.automation import Automation


def test_automation_is_a_contract_type_with_a_bare_id() -> None:
    assert Automation.type_id("automation") == "automation"


def test_one_without_triggers_is_a_scene() -> None:
    assert Automation(triggers=0).scene
    assert not Automation(triggers=2).scene


def test_describe_says_what_it_does_and_how_it_last_went() -> None:
    morning = "weekdays at 07:00: tapo.set_light light=tapo.desk on=true"
    assert Automation(triggers=1, summary=morning).describe() == morning
    assert Automation(triggers=1, enabled=False, summary=morning).describe() == f"off; {morning}"
    assert Automation(summary="tv.power on=true").describe() == "scene; tv.power on=true"
    assert Automation(triggers=1, running=True, summary="x").describe() == "running; x"
    failed = Automation(triggers=1, summary="x", last_outcome="failed", last_error="TV is off")
    assert failed.describe() == "x; last run failed: TV is off"
    assert Automation(triggers=1, last_outcome="partial").describe() == "last run partial"
