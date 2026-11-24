export function render(path: string, content: unknown): Promise<string>;
export function stalePaths(
  files: Readonly<Record<string, unknown>>,
  read: (path: string) => string | null,
): Promise<string[]>;
export const SHELL_PLUGINS: readonly string[];
export function shellFiles(
  plugins: Readonly<Record<string, unknown>>,
  ids?: readonly string[],
): Record<string, unknown>;
