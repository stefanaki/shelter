import type { Plugin } from "vite";

export interface AppColors {
  /** The system bars: the dark theme's `sidebar`. */
  bars: string;
  /** The splash screen: the dark theme's `background`. */
  background: string;
}
export function appColors(css: string): AppColors;
export function webManifest(colors: AppColors): string;
export function serviceWorker(
  files: Iterable<string>,
  template?: string,
): string;
export function pwa(): Plugin;
