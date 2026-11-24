export function shim(module: string, names: readonly string[]): string;
export function writeShims(
  dist: string,
  base: string,
  shared: Readonly<Record<string, string>>,
  names: Readonly<Record<string, readonly string[]>>,
): string[];
