export const ALLOWED_CSS: readonly string[];
export const THEME: string;
export function stylingProblems(
  paths: readonly string[],
  text: (path: string) => string,
): string[];
