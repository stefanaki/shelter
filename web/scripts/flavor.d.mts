export const FLAVORS_DIR: string;
export const DEFAULT_FLAVOR: string;
export function flavors(dir?: string): string[];
export function flavorName(name: string | undefined, dir?: string): string;
export function flavorEntry(name: string | undefined, dir?: string): string;
