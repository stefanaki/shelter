// The TV app's messages, in the hub's locale; before pairing, in the browser's language.
import type { Locale } from "./api.gen";

const en = {
  "conn.connecting": "Connecting to the hub…",
  "conn.offline": "Hub offline, retrying…",

  "pair.title": "Pair this TV",
  "pair.scan": "Ask the owner to scan this code with their phone",
  "pair.orEnter": "or enter the code in Settings → Pairing",
  "pair.waiting": "Waiting for approval…",
  "pair.denied": "The request was denied.",
  "pair.expired": "The code expired.",
  "pair.retry": "Get a new code",
  "pair.error": "Can't reach the hub: {message}",
  "pair.firstOwner":
    "First device? On the hub's computer run: shelter clients approve {code}",

  "tv.usePhone": "Use the Shelter app on your phone",

  "player.loading": "Loading…",
  "player.paused": "Paused",
  "player.live": "Live",
  "player.hintPause": "pause",
  "player.hintSeek": "seek",
  "player.hintStop": "stop",
  "key.ok": "OK",
  "key.back": "Back",
};

export type MessageKey = keyof typeof en;
export type Translate = (
  key: MessageKey,
  vars?: Record<string, string | number>,
) => string;

const el: Record<MessageKey, string> = {
  "conn.connecting": "Σύνδεση με τον κόμβο…",
  "conn.offline": "Ο κόμβος δεν απαντά, νέα προσπάθεια…",

  "pair.title": "Σύζευξη τηλεόρασης",
  "pair.scan":
    "Ζητήστε από τον ιδιοκτήτη να σαρώσει αυτόν τον κωδικό με το κινητό του",
  "pair.orEnter": "ή να εισαγάγει τον κωδικό στις Ρυθμίσεις → Σύζευξη",
  "pair.waiting": "Αναμονή για έγκριση…",
  "pair.denied": "Το αίτημα απορρίφθηκε.",
  "pair.expired": "Ο κωδικός έληξε.",
  "pair.retry": "Νέος κωδικός",
  "pair.error": "Δεν υπάρχει σύνδεση με τον κόμβο: {message}",
  "pair.firstOwner":
    "Πρώτη συσκευή; Στον υπολογιστή του κόμβου εκτελέστε: shelter clients approve {code}",

  "tv.usePhone": "Χρησιμοποιήστε την εφαρμογή Shelter στο κινητό σας",

  "player.loading": "Φόρτωση…",
  "player.paused": "Σε παύση",
  "player.live": "Ζωντανά",
  "player.hintPause": "παύση",
  "player.hintSeek": "μετακίνηση",
  "player.hintStop": "διακοπή",
  "key.ok": "OK",
  "key.back": "Πίσω",
};

const CATALOGS: Record<Locale, Record<MessageKey, string>> = { en, el };

export function translator(locale: Locale): Translate {
  const catalog = CATALOGS[locale];
  return (key, vars) => {
    const s = catalog[key];
    if (!vars) return s;
    return s.replace(/\{(\w+)\}/g, (m, name: string) =>
      name in vars ? String(vars[name]) : m,
    );
  };
}

/** The first of the browser's languages the app has. */
export function browserLocale(
  languages: readonly string[] = navigator.languages,
): Locale {
  for (const tag of languages) {
    const language = tag.split("-")[0]?.toLowerCase();
    if (language === "en" || language === "el") return language;
  }
  return "en";
}

/** The BCP 47 tag `Intl` formats dates in. */
export const intlTag = (locale: Locale) =>
  locale === "el" ? "el-GR" : "en-GB";
