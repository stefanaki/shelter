"""`shelter serve` as a person runs it: a real process on an empty config."""

import os
import signal
import subprocess
import sys
import time
from pathlib import Path

START_WAIT = 20.0


def test_serve_starts_on_an_empty_config_and_stops_cleanly(tmp_path: Path) -> None:
    env = os.environ | {
        "SHELTER_CONFIG_DIR": str(tmp_path / "config"),
        "SHELTER_DATA_DIR": str(tmp_path / "data"),
        "SHELTER_RUNTIME_DIR": str(tmp_path / "run"),
        "SHELTER_PROCESSES": "off",
    }
    cli = [sys.executable, "-m", "shelter"]
    hub = subprocess.Popen(
        [*cli, "serve", "--host", "127.0.0.1", "--port", "0"],
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )
    try:
        deadline = time.monotonic() + START_WAIT
        listed = subprocess.run([*cli, "clients", "list"], env=env, capture_output=True, text=True)
        while listed.returncode != 0 and hub.poll() is None and time.monotonic() < deadline:
            time.sleep(0.1)
            listed = subprocess.run(
                [*cli, "clients", "list"], env=env, capture_output=True, text=True
            )
        assert listed.returncode == 0, listed.stderr
        assert "No paired clients" in listed.stdout
    finally:
        hub.send_signal(signal.SIGINT)
        try:
            output, _ = hub.communicate(timeout=START_WAIT)
        except subprocess.TimeoutExpired:
            hub.kill()
            raise

    assert hub.returncode == 0, output
    assert "no owner paired yet" in output
    assert (tmp_path / "data" / "shelter.db").exists()
    assert not (tmp_path / "run" / "admin.sock").exists()
