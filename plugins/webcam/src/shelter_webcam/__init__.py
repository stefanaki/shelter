from shelter_core import Plugin

from shelter_webcam.connection import Webcam
from shelter_webcam.devices import Machine
from shelter_webcam.entities import Camera
from shelter_webcam.suggestions import suggestions

PLUGIN = Plugin(
    "webcam",
    "Webcam",
    Webcam,
    types=[Camera],
    suggest=suggestions(Machine),
    guidance=(
        "The webcam (a media.stream_source entity) shows a live picture to the person; you "
        "cannot see the picture yourself. Play it on a screen with media.player.play, its id "
        "as the item."
    ),
)
