// For the shadcn CLI (components.json): the SDK's components drawn with the preset.
import type { Config } from "tailwindcss";
import preset from "./tailwind";

export default {
  presets: [preset],
  content: { relative: true, files: ["./src/**/*.{ts,tsx}"] },
} satisfies Config;
