"""How each `media.tv.remote` command reaches a webOS TV."""

# media.tv.remote commands that set state through the TV's API rather than pressing a button
# (so `mute` mutes, where the MUTE button would toggle).
STATE_COMMANDS = {"volume_up", "volume_down", "mute", "unmute", "channel_up", "channel_down"}
# The other media.tv.remote commands -> webOS remote button names. Playback goes through the
# buttons rather than the media.controls API: apps like Jellyfin and Netflix ignore the API
# but act on the buttons.
BUTTONS = {
    "play": "PLAY",
    "pause": "PAUSE",
    "stop": "STOP",
    "rewind": "REWIND",
    "fast_forward": "FASTFORWARD",
    "subtitles": "CC",
    "audio_track": "SAP",
    "up": "UP",
    "down": "DOWN",
    "left": "LEFT",
    "right": "RIGHT",
    "ok": "ENTER",
    "back": "BACK",
    "exit": "EXIT",
    "home": "HOME",
    "settings": "MENU",
    "source": "INPUT_HUB",
    "info": "INFO",
    "guide": "GUIDE",
    "recent": "RECENT",
    "red": "RED",
    "green": "GREEN",
    "yellow": "YELLOW",
    "blue": "BLUE",
    **{d: d for d in "0123456789"},
}
