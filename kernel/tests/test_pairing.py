import pytest
from shelter.auth import Pairing, PairingRequest
from shelter_core import NotFound, PermissionDenied


class Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


@pytest.fixture
def clock() -> Clock:
    return Clock()


@pytest.fixture
def pairing(clock: Clock) -> Pairing:
    return Pairing(clock, max_pending=3)


def check(pairing: Pairing, started: PairingRequest) -> PairingRequest:
    return pairing.check(started.id, started.secret)


def test_a_request_is_approved_with_a_role(pairing: Pairing) -> None:
    started = pairing.create("Kitchen tablet")
    assert len(started.code) == 6
    assert started.code.isdigit()
    assert check(pairing, started).status == "pending"

    pairing.approve(started.code, "guest")
    checked = check(pairing, started)

    assert checked.status == "approved"
    assert checked.role == "guest"
    assert checked.name == "Kitchen tablet"


def test_the_approver_may_rename_the_client(pairing: Pairing) -> None:
    started = pairing.create("Kitchen tablet")

    pairing.approve(started.code, "owner", name="Phone")

    assert check(pairing, started).name == "Phone"


def test_a_request_without_a_name_gets_one(pairing: Pairing) -> None:
    assert pairing.create("  ").name == "New device"


def test_a_finished_request_can_be_collected_once(pairing: Pairing) -> None:
    started = pairing.create("Kitchen tablet")
    pairing.approve(started.code, "owner")
    assert check(pairing, started).status == "approved"

    with pytest.raises(NotFound):
        check(pairing, started)


def test_a_wrong_secret_does_not_collect(pairing: Pairing) -> None:
    started = pairing.create("Kitchen tablet")
    pairing.approve(started.code, "owner")

    with pytest.raises(NotFound):
        pairing.check(started.id, "guess")
    assert check(pairing, started).status == "approved"


def test_a_non_ascii_secret_does_not_collect(pairing: Pairing) -> None:
    started = pairing.create("Kitchen tablet")

    with pytest.raises(NotFound):
        pairing.check(started.id, "κλειδί")


def test_a_denied_request_is_collected_as_denied(pairing: Pairing) -> None:
    started = pairing.create("Kitchen tablet")

    pairing.deny(started.code)
    checked = check(pairing, started)

    assert checked.status == "denied"
    assert checked.role is None


def test_a_request_expires(pairing: Pairing, clock: Clock) -> None:
    started = pairing.create("Kitchen tablet")
    clock.now += 10 * 60

    assert pairing.pending() == []
    with pytest.raises(NotFound):
        pairing.approve(started.code, "owner")
    with pytest.raises(NotFound):
        check(pairing, started)


def test_pending_requests_are_capped(pairing: Pairing) -> None:
    for n in range(3):
        pairing.create(f"device {n}")

    with pytest.raises(PermissionDenied):
        pairing.create("one more")


def test_codes_name_one_pending_request(pairing: Pairing) -> None:
    first = pairing.create("Kitchen tablet")
    pairing.approve(first.code, "owner")

    with pytest.raises(NotFound):
        pairing.approve(first.code, "guest")
    with pytest.raises(NotFound):
        pairing.deny(first.code)
    assert pairing.pending() == []


def test_listeners_hear_each_change_and_a_failing_one_is_logged(
    pairing: Pairing, caplog: pytest.LogCaptureFixture
) -> None:
    heard: list[str] = []

    def fail() -> None:
        raise RuntimeError("listener broke")

    pairing.on_change(fail)
    pairing.on_change(lambda: heard.append("changed"))

    first = pairing.create("Kitchen tablet")
    second = pairing.create("TV")
    pairing.approve(first.code, "owner")
    pairing.deny(second.code)

    assert heard == ["changed"] * 4
    assert "pairing listener failed" in caplog.text
