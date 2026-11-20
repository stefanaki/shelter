// Message catalogs (en, el) and formatting through Intl with the UI's locale.
import { el } from "./el";
import { en, type MessageKey } from "./en";

export type { MessageKey };
import { translator as sdkTranslator, type Locale, type Translate as SdkTranslate } from "@shelter/sdk";

export { intlTag, isLocale, LOCALES, type Locale } from "@shelter/sdk";
export const CATALOGS: Record<Locale, Record<MessageKey, string>> = { en, el };

export type Translate = SdkTranslate<MessageKey>;

export const translator = (locale: Locale): Translate => sdkTranslator(CATALOGS, locale);
