// The media interfaces' entries (architecture §8): a plugin whose entity is a player or a
// stream source gets these when its own UI registers none for the entity's types.
import { MonitorPlayIcon, VideoCameraIcon } from "@phosphor-icons/react";
import type { PluginUi } from "@shelter/sdk";
import { NowPlaying } from "./components/NowPlaying";
import { PlayerCard } from "./components/PlayerCard";
import { VideoView } from "./components/VideoView";
import { PLAYER } from "./media";
import { playerTone } from "./tone";

export const STREAM_SOURCE = "media.stream_source";

/** From this size a stream source's card plays the live picture; smaller ones show a still. */
const LIVE_FROM = { w: 4, h: 3 };

export const mediaUi = {
  entities: {
    [PLAYER]: {
      sizes: { min: [3, 2], default: [4, 2], max: [6, 3] },
      icon: () => MonitorPlayIcon,
      tone: playerTone,
      card: ({ entity, size }) => <PlayerCard entity={entity} size={size} />,
      detail: ({ entity, close }) => (
        <NowPlaying entity={entity} onStop={close} />
      ),
    },
    [STREAM_SOURCE]: {
      sizes: { min: [3, 2], default: [LIVE_FROM.w, LIVE_FROM.h], max: [8, 6] },
      icon: () => VideoCameraIcon,
      card: ({ entity, size }) => (
        <VideoView
          entity={entity}
          fill
          still={size.w < LIVE_FROM.w || size.h < LIVE_FROM.h}
        />
      ),
    },
  },
} satisfies PluginUi;
