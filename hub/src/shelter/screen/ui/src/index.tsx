// The screen plugin's UI: a screen player's card, by size. The player itself is the TV app
// (web/src/tv/Player.tsx); the shell's player detail holds its full controls.
import { PlayerCard, playerTone, type PluginUi } from "@shelter/sdk";
import { MonitorPlay } from "@phosphor-icons/react";

const PLAYER = "media_player";

export default {
  sizes: { [PLAYER]: { min: [3, 2], default: [4, 2], max: [6, 3] } },
  icon: () => MonitorPlay,
  tone: playerTone,
  card: ({ entity, size }) => (entity.type === PLAYER ? <PlayerCard entity={entity} size={size} /> : null),
} satisfies PluginUi;
