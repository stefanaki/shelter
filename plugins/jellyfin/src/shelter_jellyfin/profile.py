"""A Jellyfin `DeviceProfile` from a player's `PlayerProfile`."""

from pydantic import JsonValue
from shelter_core.media import PlayerProfile

# Subtitle formats that are pictures: they cannot become WebVTT and are burned into a transcode.
IMAGE_SUBTITLES = ("dvdsub", "pgssub", "dvbsub", "xsub", "vobsub")


def device_profile(p: PlayerProfile, max_bitrate: int) -> dict[str, JsonValue]:
    """Direct play what the player decodes, else HLS with fMP4 segments (H.264 and stereo AAC);
    text subtitles as external WebVTT."""
    video_limits: list[JsonValue] = [
        {"Condition": "LessThanEqual", "Property": "Width", "Value": str(p.max_width)},
        {"Condition": "LessThanEqual", "Property": "Height", "Value": str(p.max_height)},
    ]
    channels: list[JsonValue] = [
        {
            "Condition": "LessThanEqual",
            "Property": "AudioChannels",
            "Value": str(p.max_audio_channels),
        }
    ]
    formats = [(f, "External") for f in p.subtitle_formats] + [
        (f, "Encode") for f in IMAGE_SUBTITLES
    ]
    subtitles: list[JsonValue] = [{"Format": f, "Method": method} for f, method in formats]
    transcoding: list[JsonValue] = []
    if p.hls:
        transcoding.append(
            {
                "Type": "Video",
                "Container": "mp4",
                "Protocol": "hls",
                "VideoCodec": "h264",
                "AudioCodec": "aac",
                "Context": "Streaming",
                "MaxAudioChannels": "2",
                "BreakOnNonKeyFrames": True,
                "MinSegments": 1,
            }
        )
    codecs: list[JsonValue] = [
        {"Type": "Video", "Codec": codec, "Conditions": video_limits} for codec in p.video_codecs
    ]
    codecs.append({"Type": "VideoAudio", "Conditions": channels})
    return {
        "Name": p.name,
        "MaxStreamingBitrate": max_bitrate,
        "MaxStaticBitrate": max_bitrate,
        "DirectPlayProfiles": [
            {
                "Type": "Video",
                "Container": ",".join(p.containers),
                "VideoCodec": ",".join(p.video_codecs),
                "AudioCodec": ",".join(p.audio_codecs),
            }
        ],
        "TranscodingProfiles": transcoding,
        "ContainerProfiles": [],
        "CodecProfiles": codecs,
        "SubtitleProfiles": subtitles,
    }
