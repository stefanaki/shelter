// Text for people: the hub's `Text` (a string, or one per locale) and message catalogs.
// The shell and each plugin UI keep their own catalogs, in en and el.
import { useCallback } from "react";
import { useHost } from "./host";

export type Locale = "en" | "el";
export const LOCALES: readonly Locale[] = ["en", "el"];

/** Text from the hub: a string, or one per locale. */
export type Text = string | { [locale: string]: string | undefined };

/** BCP 47 tag for Intl and speech: el-GR, en-GB. */
export const intlTag = (locale: Locale) => (locale === "el" ? "el-GR" : "en-GB");

export function isLocale(value: unknown): value is Locale {
  return value === "en" || value === "el";
}

/** The text for this locale, falling back to English, then to any language given. */
export function text(value: Text | null | undefined, locale: Locale): string {
  if (value == null) return "";
  if (typeof value === "string") return value;
  return value[locale] ?? value.en ?? Object.values(value)[0] ?? "";
}

export type Vars = Record<string, string | number>;
export type Translate<K extends string> = (key: K, vars?: Vars) => string;

/** A lookup for one catalog: `{name}` placeholders are filled from `vars`. */
export function translator<K extends string>(
  catalogs: { en: Record<K, string> } & Partial<Record<Locale, Record<K, string>>>,
  locale: Locale,
): Translate<K> {
  const catalog = catalogs[locale] ?? catalogs.en;
  return (key, vars) => {
    const s = catalog[key] ?? catalogs.en[key] ?? key;
    if (!vars) return s;
    return s.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m));
  };
}

/**
 * A plugin's messages. Every key of `en` must be in `el` too (the type checker says so).
 *
 *     export const useT = defineMessages({ en: { "on": "On" }, el: { "on": "Αναμμένο" } });
 *     const t = useT(); t("on");
 */
export function defineMessages<K extends string>(catalogs: {
  en: Record<K, string>;
  el: Record<K, string>;
}): () => Translate<K> {
  const cache: Partial<Record<Locale, Translate<K>>> = {};
  const get = (locale: Locale) => (cache[locale] ??= translator(catalogs, locale));
  return function useT() {
    const locale = useHost((s) => s.locale);
    return get(locale);
  };
}

export function useLocale(): Locale {
  return useHost((s) => s.locale);
}

/** Hub `Text` -> a string in the UI's language. */
export function useText(): (value: Text | null | undefined) => string {
  const locale = useLocale();
  return useCallback((value) => text(value, locale), [locale]);
}

/** The SDK's own strings (cards' badges, the media browser). */
export const useSdkT = defineMessages({
  en: {
    "entity.unavailable": "Unavailable",
    "entity.stale": "Last known",
    "value.on": "On",
    "value.off": "Off",
    "action.cancel": "Cancel",
    "action.confirm": "Confirm",
    "action.retry": "Try again",
    "state.loading": "Loading",
    "state.error": "Something went wrong",
    "state.empty": "Nothing here yet",
  },
  el: {
    "entity.unavailable": "Μη διαθέσιμο",
    "entity.stale": "Τελευταία γνωστή",
    "value.on": "Ενεργό",
    "value.off": "Ανενεργό",
    "action.cancel": "Άκυρο",
    "action.confirm": "Επιβεβαίωση",
    "action.retry": "Ξανά",
    "state.loading": "Φόρτωση",
    "state.error": "Κάτι πήγε στραβά",
    "state.empty": "Τίποτα ακόμα",
  },
});
