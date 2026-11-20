// Small stroke icons for controls. SVG rather than ▶ ⏸ characters, which some
// phones draw as color emoji.
const PATHS = {
  play: "M8 5.5v13l10.5-6.5z",
  pause: "M8 5.5v13M16 5.5v13",
  stop: "M6.5 6.5h11v11h-11z",
  rewind: "M11.5 6.5 5 12l6.5 5.5zM19 6.5 12.5 12l6.5 5.5z",
  forward: "M12.5 6.5 19 12l-6.5 5.5zM5 6.5l6.5 5.5L5 17.5z",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  speaker: "M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11",
  muted: "M4 9.5h3.5L12 5.5v13l-4.5-4H4zM16 9.5l5 5M21 9.5l-5 5",
  up: "M6 15l6-6 6 6",
  down: "M6 9l6 6 6-6",
  left: "M15 6l-6 6 6 6",
  right: "M9 6l6 6-6 6",
  back: "M9 7 4.5 11.5 9 16M5 11.5h9a5 5 0 0 1 0 10h-2",
  home: "M4.5 11 12 4.5l7.5 6.5M6.5 9.5v9.5h11V9.5",
  // Sliders: reads as "settings" without a detailed gear.
  settings: "M4 7.5h9M17 7.5h3M4 16.5h3M11 16.5h9M15 5.5v4M9 14.5v4",
  exit: "M6.5 6.5l11 11M17.5 6.5l-11 11",
  // A screen with an arrow going in: the list of inputs.
  source: "M10 5.5h9.5v13H10M3.5 12h10M10.5 9l3 3-3 3",
  info: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 1 0 0-17zM12 11v5.5M12 7.5v.5",
  // A programme grid.
  guide: "M4 5.5h16v13H4zM4 10h16M4 14.5h16M9.5 5.5v13",
  // A clock with a back arrow.
  recent: "M5.5 8.5A7.5 7.5 0 1 1 4.5 12M4.5 4.5v4h4M12 8v4l2.5 2",
  subtitles: "M3.5 6h17v12h-17zM7 11h3.5M13 11h4M7 14.5h6M15.5 14.5H17",
  // A speech bubble: the language of the sound.
  audioTrack: "M4 5.5h16v10H10l-4.5 3.5v-3.5H4zM8 9.5h8M8 12h5",
  // Corners going out, and coming in.
  fullscreen: "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5",
  exitFullscreen: "M9 4v5H4M15 4v5h5M20 15h-5v5M4 15h5v5",
} as const;

export type IconName = keyof typeof PATHS;

const FILLED: ReadonlySet<IconName> = new Set(["play", "stop", "rewind", "forward"]);

export function Icon({ name }: { name: IconName }) {
  const filled = FILLED.has(name);
  return (
    <svg
      viewBox="0 0 24 24"
      width="1.25em"
      height="1.25em"
      aria-hidden="true"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={filled ? 1 : 2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
