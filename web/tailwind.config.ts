import preset from "@shelter/sdk/tailwind";
import type { Config } from "tailwindcss";

export default {
  presets: [preset],
  content: { relative: true, files: ["./index.html", "./src/**/*.{ts,tsx}", "./sdk/src/**/*.{ts,tsx}"] },
} satisfies Config;
