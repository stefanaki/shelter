export function render(path: string, content: unknown): Promise<string>;
export function stalePaths(
  files: Readonly<Record<string, unknown>>,
  read: (path: string) => string | null,
): Promise<string[]>;
