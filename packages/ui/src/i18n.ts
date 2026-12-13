import { useHost } from "./host";
import type { Locale } from "./wire.gen";

export type { Locale };
export const LOCALES: readonly Locale[] = ["en", "el"];

/** Text from the hub: a string, or one per locale. */
export type Text = string | { [locale: string]: string | undefined };

/** BCP 47 tag for Intl and speech: el-GR, en-GB. */
export const intlTag = (locale: Locale) =>
  locale === "el" ? "el-GR" : "en-GB";

export function isLocale(value: unknown): value is Locale {
  return value === "en" || value === "el";
}

/** The text for this locale, falling back to English, then to any language given. */
export function text(value: Text | null | undefined, locale: Locale): string {
  if (value == null) return "";
  if (typeof value === "string") return value;
  return value[locale] ?? value.en ?? Object.values(value)[0] ?? "";
}

/** A number as cards, charts and tables show it: fewer decimals as it grows; "—" when
 * missing; `unit` after a space. */
export function formatNumber(
  value: number | null | undefined,
  locale: Locale,
  unit?: string | null,
): string {
  if (value == null) return "—";
  const size = Math.abs(value);
  const digits = size >= 10 ? 0 : size >= 1 ? 1 : 2;
  const n = new Intl.NumberFormat(intlTag(locale), {
    maximumFractionDigits: digits,
  }).format(value);
  return unit ? `${n} ${unit}` : n;
}

export type Vars = Record<string, string | number>;
export type Translate<K extends string> = (key: K, vars?: Vars) => string;

/** A lookup for one catalog: `{name}` placeholders are filled from `vars`. */
export function translator<K extends string>(
  catalogs: { en: Record<K, string> } & Partial<
    Record<Locale, Record<K, string>>
  >,
  locale: Locale,
): Translate<K> {
  const catalog = catalogs[locale] ?? catalogs.en;
  return (key, vars) => {
    const s = catalog[key] ?? catalogs.en[key] ?? key;
    if (!vars) return s;
    return s.replace(/\{(\w+)\}/g, (m, name: string) =>
      name in vars ? String(vars[name]) : m,
    );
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
  const get = (locale: Locale) =>
    (cache[locale] ??= translator(catalogs, locale));
  return function useT() {
    const locale = useHost((s) => s.locale);
    return get(locale);
  };
}

export function useLocale(): Locale {
  return useHost((s) => s.locale);
}

/** The SDK's own strings (cards' badges, states, forms). */
const SDK_MESSAGES = {
  en: {
    "time.justNow": "just now",
    "age.now": "now",
    "age.minutes": "{n} min",
    "age.hours": "{n} h",
    "age.days": "{n} d",
    "colour.custom": "Custom colour",
    "colour.nth": "{name} {n}",
    "colour.red": "Red",
    "colour.orange": "Orange",
    "colour.gold": "Gold",
    "colour.green": "Green",
    "colour.cyan": "Cyan",
    "colour.blue": "Blue",
    "colour.purple": "Purple",
    "colour.pink": "Pink",
    "colour.white": "White",
    "action.cancel": "Cancel",
    "action.confirm": "Confirm",
    "action.back": "Back",
    "action.retry": "Try again",
    "action.close": "Close",
    "action.search": "Search this page",
    "graph.zoomIn": "Zoom in",
    "graph.zoomOut": "Zoom out",
    "graph.fit": "Fit to the screen",
    "nav.crumbs": "Where you are",
    "nav.folded": "Places between",
    "nav.sections": "Sections",
    "nav.more": "More",
    "state.loading": "Loading",
    "state.error": "Something went wrong",
    "state.empty": "Nothing here yet",
    "query.failed": "Can't load right now",
    "query.empty": "No data",
    "query.wrongKind": "It got data it can't show",
    "chart.other": "Other",
    "form.save": "Save",
    "form.choose": "Choose…",
    "form.required": "Required",
    "form.number": "Not a number",
    "form.integer": "Must be a whole number",
    "form.min": "At least {min}",
    "form.max": "At most {max}",
    "form.minLength": "Characters: at least {min}",
    "form.maxLength": "Characters: at most {max}",
    "form.pattern": "Not in the expected form",
    "form.option": "Not one of the choices",
    "form.minItems": "Items: at least {min}",
    "form.maxItems": "Items: at most {max}",
    "form.default": "Default",
    "form.defaultIs": "default {value}",
    "form.reset": "Reset to default",
    "form.changed": "Changed: {count}",
    "form.on": "On",
    "form.off": "Off",
    "form.none": "None",
    "form.removed": "Removed on save: {keys}",
    "form.misfit":
      "The stored value no longer fits this field. Edit it as JSON.",
    "form.jsonAt": "Not valid JSON: line {line}, column {column}",
    "form.jsonObject": "Must be a JSON object",
    "form.format": "Format",
    "form.menu": "Actions for {name}",
    "form.editJson": "Edit as JSON",
    "form.editFields": "Edit the fields",
    "form.jsonOnly": "This JSON does not fit the fields, so it stays JSON.",
    "form.toNone": "Set to None",
    "form.toValue": "Fill in",
    "form.above": "More than {min}",
    "form.below": "Less than {max}",
    "form.multipleOf": "Must be a multiple of {step}",
    "form.between": "{min}–{max}",
    "form.atLeast": "at least {min}",
    "form.atMost": "at most {max}",
    "form.moreThan": "more than {min}",
    "form.lessThan": "less than {max}",
    "form.characters": "Characters: {range}",
    "form.items": "Items: {range}",
    "form.item": "Item {n}: {message}",
    "form.at": "{path}: {message}",
    "form.wrong": "Errors: {count}",
    "form.refused": "Not saved",
    "form.unique": "Each item only once",
    "form.addValue": "Type, then Enter",
    "form.removeValue": "Remove {value}",
    "form.search": "Search…",
    "form.noMatch": "No matches",
    "form.suggestions": "Suggestions",
    "form.suggesting": "Looking for suggestions…",
    "form.noSuggestions": "No suggestions",
    "form.saved": "Saved",
    "form.replace": "Replace",
    "form.clear": "Clear",
    "form.clearing": "Cleared on save",
    "form.newSecret": "The new value",
    "form.keepSecret": "Keep the saved value",
    "form.connected": "Connected",
    "form.notConnected": "Not connected",
    "form.disconnect": "Disconnect",
    "form.disconnecting": "Disconnected on save",
    "form.undo": "Undo",
    "form.itemN": "Item {n}",
    "form.add": "Add",
    "form.removeItem": "Remove item {n}",
    "form.moveUp": "Move up",
    "form.moveDown": "Move down",
    "form.duplicate": "Duplicate",
    "form.remove": "Remove",
    "form.position": "{list}: {n} of {count}",
    "form.misfitItem":
      "Stored in a shape this item no longer has. Edit the list as JSON.",
    "form.key": "Key",
    "form.value": "Value",
    "form.uniqueKeys": "Each key only once",
  },
  el: {
    "time.justNow": "μόλις τώρα",
    "age.now": "τώρα",
    "age.minutes": "{n} λεπ.",
    "age.hours": "{n} ώρ.",
    "age.days": "{n} ημ.",
    "colour.custom": "Άλλο χρώμα",
    "colour.nth": "{name} {n}",
    "colour.red": "Κόκκινο",
    "colour.orange": "Πορτοκαλί",
    "colour.gold": "Χρυσαφί",
    "colour.green": "Πράσινο",
    "colour.cyan": "Γαλάζιο",
    "colour.blue": "Μπλε",
    "colour.purple": "Μωβ",
    "colour.pink": "Ροζ",
    "colour.white": "Λευκό",
    "action.cancel": "Άκυρο",
    "action.confirm": "Επιβεβαίωση",
    "action.back": "Πίσω",
    "action.retry": "Ξανά",
    "action.close": "Κλείσιμο",
    "action.search": "Αναζήτηση στη σελίδα",
    "graph.zoomIn": "Μεγέθυνση",
    "graph.zoomOut": "Σμίκρυνση",
    "graph.fit": "Προσαρμογή στην οθόνη",
    "nav.crumbs": "Πού βρίσκεστε",
    "nav.folded": "Ενδιάμεσα σημεία",
    "nav.sections": "Ενότητες",
    "nav.more": "Περισσότερα",
    "state.loading": "Φόρτωση",
    "state.error": "Κάτι πήγε στραβά",
    "state.empty": "Τίποτα ακόμα",
    "query.failed": "Δεν φορτώνει αυτή τη στιγμή",
    "query.empty": "Δεν υπάρχουν δεδομένα",
    "query.wrongKind": "Ήρθαν δεδομένα που δεν μπορούν να εμφανιστούν",
    "chart.other": "Άλλα",
    "form.save": "Αποθήκευση",
    "form.choose": "Επιλογή…",
    "form.required": "Υποχρεωτικό",
    "form.number": "Δεν είναι αριθμός",
    "form.integer": "Πρέπει να είναι ακέραιος",
    "form.min": "Τουλάχιστον {min}",
    "form.max": "Το πολύ {max}",
    "form.minLength": "Χαρακτήρες: τουλάχιστον {min}",
    "form.maxLength": "Χαρακτήρες: το πολύ {max}",
    "form.pattern": "Δεν έχει τη σωστή μορφή",
    "form.option": "Δεν είναι μία από τις επιλογές",
    "form.minItems": "Στοιχεία: τουλάχιστον {min}",
    "form.maxItems": "Στοιχεία: το πολύ {max}",
    "form.default": "Προεπιλογή",
    "form.defaultIs": "προεπιλογή {value}",
    "form.reset": "Επαναφορά στην προεπιλογή",
    "form.changed": "Αλλαγές: {count}",
    "form.on": "Ενεργό",
    "form.off": "Ανενεργό",
    "form.none": "Κανένα",
    "form.removed": "Αφαιρούνται με την αποθήκευση: {keys}",
    "form.misfit":
      "Η αποθηκευμένη τιμή δεν ταιριάζει πια σε αυτό το πεδίο. Επεξεργαστείτε την ως JSON.",
    "form.jsonAt": "Μη έγκυρο JSON: γραμμή {line}, στήλη {column}",
    "form.jsonObject": "Πρέπει να είναι αντικείμενο JSON",
    "form.format": "Μορφοποίηση",
    "form.menu": "Ενέργειες για {name}",
    "form.editJson": "Επεξεργασία ως JSON",
    "form.editFields": "Επεξεργασία των πεδίων",
    "form.jsonOnly": "Αυτό το JSON δεν ταιριάζει στα πεδία, οπότε μένει JSON.",
    "form.toNone": "Ορισμός σε Κανένα",
    "form.toValue": "Συμπλήρωση",
    "form.above": "Περισσότερο από {min}",
    "form.below": "Λιγότερο από {max}",
    "form.multipleOf": "Πρέπει να είναι πολλαπλάσιο του {step}",
    "form.between": "{min}–{max}",
    "form.atLeast": "τουλάχιστον {min}",
    "form.atMost": "το πολύ {max}",
    "form.moreThan": "περισσότερο από {min}",
    "form.lessThan": "λιγότερο από {max}",
    "form.characters": "Χαρακτήρες: {range}",
    "form.items": "Στοιχεία: {range}",
    "form.item": "Στοιχείο {n}: {message}",
    "form.at": "{path}: {message}",
    "form.wrong": "Σφάλματα: {count}",
    "form.refused": "Δεν αποθηκεύτηκε",
    "form.unique": "Κάθε στοιχείο μόνο μία φορά",
    "form.addValue": "Γράψτε και πατήστε Enter",
    "form.removeValue": "Αφαίρεση του {value}",
    "form.search": "Αναζήτηση…",
    "form.noMatch": "Κανένα αποτέλεσμα",
    "form.suggestions": "Προτάσεις",
    "form.suggesting": "Αναζήτηση προτάσεων…",
    "form.noSuggestions": "Καμία πρόταση",
    "form.saved": "Αποθηκευμένο",
    "form.replace": "Αντικατάσταση",
    "form.clear": "Διαγραφή",
    "form.clearing": "Διαγράφεται με την αποθήκευση",
    "form.newSecret": "Η νέα τιμή",
    "form.keepSecret": "Διατήρηση της αποθηκευμένης τιμής",
    "form.connected": "Συνδεδεμένο",
    "form.notConnected": "Μη συνδεδεμένο",
    "form.disconnect": "Αποσύνδεση",
    "form.disconnecting": "Αποσυνδέεται με την αποθήκευση",
    "form.undo": "Αναίρεση",
    "form.itemN": "Στοιχείο {n}",
    "form.add": "Προσθήκη",
    "form.removeItem": "Αφαίρεση του στοιχείου {n}",
    "form.moveUp": "Μετακίνηση πάνω",
    "form.moveDown": "Μετακίνηση κάτω",
    "form.duplicate": "Αντίγραφο",
    "form.remove": "Αφαίρεση",
    "form.position": "{list}: {n} από {count}",
    "form.misfitItem":
      "Αποθηκευμένο σε μορφή που αυτό το στοιχείο δεν έχει πια. Επεξεργαστείτε τη λίστα ως JSON.",
    "form.key": "Κλειδί",
    "form.value": "Τιμή",
    "form.uniqueKeys": "Κάθε κλειδί μόνο μία φορά",
  },
};

export const useSdkT = defineMessages(SDK_MESSAGES);

/** "just now", "5 minutes ago", "yesterday": how long ago `seconds` (epoch) was. A time
 * ahead of this clock (a device's clock running fast) is "just now", never "in 33 days". */
export function formatAgo(
  seconds: number,
  locale: Locale,
  now = Date.now(),
): string {
  const since = Math.min(0, Math.round(seconds - now / 1000));
  const distance = -since;
  if (distance < 60) return translator(SDK_MESSAGES, locale)("time.justNow");
  const relative = new Intl.RelativeTimeFormat(intlTag(locale), {
    numeric: "auto",
  });
  if (distance < 3600) return relative.format(Math.round(since / 60), "minute");
  if (distance < 86400)
    return relative.format(Math.round(since / 3600), "hour");
  return relative.format(Math.round(since / 86400), "day");
}

/** "5 min", "3 h", "2 d": how long ago `seconds` (epoch) was, short, for a table's cell or a
 * tile's hint; "now" under a minute and for a time ahead of this clock. */
export function formatAge(
  seconds: number,
  locale: Locale,
  now = Date.now(),
): string {
  const t = translator(SDK_MESSAGES, locale);
  const age = Math.max(0, now / 1000 - seconds);
  if (age < 60) return t("age.now");
  if (age < 3600) return t("age.minutes", { n: Math.floor(age / 60) });
  if (age < 86400) return t("age.hours", { n: Math.floor(age / 3600) });
  return t("age.days", { n: Math.floor(age / 86400) });
}
