"""The `video` contract type and `Source`: where a live picture comes from (§5.7)."""

import pytest
from shelter_core.video import Source, Video


def test_video_is_a_contract_type_with_a_bare_id() -> None:
    assert Video.type_id("webcam") == "video"
    assert Video.capabilities == {"live", "snapshot", "audio"}


def test_a_camera_copies_h264_and_encodes_anything_else() -> None:
    assert Source.device("/dev/video0", input="h264").encode == "copy"
    camera = Source.device("/dev/video0", width=640, height=480, audio="hw:CARD=C")
    assert camera.encode == "h264"
    assert camera.size == "640x480"
    assert camera.has_audio
    assert Source.url("rtsp://door/live").size is None


def test_a_program_and_frames_need_something_to_run() -> None:
    with pytest.raises(ValueError, match="command"):
        Source.program([])
    with pytest.raises(ValueError, match="picture"):
        Source.frames([])
    assert Source.frames(["a.jpg"], fps=5) == Source("frames", ("a.jpg",), "h264", fps=5)


def test_describe_says_whether_it_works_and_who_watches() -> None:
    assert Video(error="unplugged").describe() == "not working: unplugged"
    assert Video(streaming=True, viewers=2).describe() == "on, 2 watching"
    assert Video().describe() == "off (it turns on while someone watches it)"
