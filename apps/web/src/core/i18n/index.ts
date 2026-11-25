// The shell's message catalogs (en, el) and its translator.
import {
  isLocale,
  translator as sdkTranslator,
  type Locale,
  type Translate as SdkTranslate,
} from "@shelter/sdk";
import { el } from "./el";
import { en, type MessageKey } from "./en";

export type { MessageKey };

export const CATALOGS: Record<Locale, Record<MessageKey, string>> = { en, el };

export type Translate = SdkTranslate<MessageKey>;

export const translator = (locale: Locale): Translate =>
  sdkTranslator(CATALOGS, locale);

/** The browser's first language we have, for screens shown before the hub says its own. */
export function browserLocale(
  languages: readonly string[] = navigator.languages,
): Locale {
  for (const tag of languages) {
    const language = tag.split("-")[0]?.toLowerCase();
    if (isLocale(language)) return language;
  }
  return "en";
}
