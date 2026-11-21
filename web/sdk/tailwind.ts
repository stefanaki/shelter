// The Tailwind 3 preset of the shell and the SDK (docs/ui.md §4). Colours come from the
// theme's tokens only: it replaces Tailwind's palette, so `bg-red-500` does not exist.
import type { Config } from "tailwindcss";
import animate from "tailwindcss-animate";

const token = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;
const pair = (name: string) => ({ DEFAULT: token(name), foreground: token(`${name}-foreground`) });

const preset = {
  content: [],
  // The system's scheme (U2), as a media query: no :is() selector Chromium 87 lacks.
  darkMode: "media",
  theme: {
    colors: {
      transparent: "transparent",
      current: "currentColor",
      inherit: "inherit",
      background: token("background"),
      foreground: token("foreground"),
      border: token("border"),
      input: token("input"),
      ring: token("ring"),
      card: pair("card"),
      popover: pair("popover"),
      primary: pair("primary"),
      secondary: pair("secondary"),
      muted: pair("muted"),
      accent: pair("accent"),
      destructive: pair("destructive"),
      success: pair("success"),
      warning: pair("warning"),
      info: pair("info"),
      on: pair("on"),
      offline: token("offline"),
      chart: {
        1: token("chart-1"),
        2: token("chart-2"),
        3: token("chart-3"),
        4: token("chart-4"),
        5: token("chart-5"),
      },
      sidebar: {
        DEFAULT: token("sidebar"),
        foreground: token("sidebar-foreground"),
        primary: token("sidebar-primary"),
        "primary-foreground": token("sidebar-primary-foreground"),
        accent: token("sidebar-accent"),
        "accent-foreground": token("sidebar-accent-foreground"),
        border: token("sidebar-border"),
        ring: token("sidebar-ring"),
      },
    },
    extend: {
      // The TV's focus lift (docs/ui.md §4).
      scale: { 104: "1.04" },
      boxShadow: { popover: "var(--shadow-popover)" },
      // A card's tone (docs/ui.md U19): the theme draws it from `--tone` on `[data-tone]`.
      backgroundImage: { "tone-wash": "var(--tone-wash)" },
      opacity: { tone: "var(--tone-level)" },
      textColor: { tone: "var(--tone-fg)" },
      borderColor: { tone: "rgb(var(--tone-line) / <alpha-value>)" },
      borderRadius: {
        xl: "calc(var(--radius) + 4px)",
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      fontFamily: { sans: "var(--font-sans)", mono: "var(--font-mono)" },
      keyframes: {
        "accordion-down": { from: { height: "0" }, to: { height: "var(--radix-accordion-content-height)" } },
        "accordion-up": { from: { height: "var(--radix-accordion-content-height)" }, to: { height: "0" } },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
      },
    },
  },
  plugins: [animate],
} satisfies Config;

export default preset;
