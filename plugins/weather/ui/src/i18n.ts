// Messages, in en and el.
import { defineMessages, translator, type Locale } from "@shelter/sdk";

const messages = {
  en: {
    "weather.feels": "Feels {temp}",
    "weather.humidity": "Humidity {value}%",
    "weather.now": "Now",
    "weather.sunrise": "Sunrise",
    "weather.sunset": "Sunset",
    "weather.today": "Today",
    "weather.wind": "Wind {value} {unit}",
    "wmo.0": "Clear",
    "wmo.1": "Mostly clear",
    "wmo.2": "Partly cloudy",
    "wmo.3": "Overcast",
    "wmo.45": "Fog",
    "wmo.48": "Freezing fog",
    "wmo.51": "Light drizzle",
    "wmo.53": "Drizzle",
    "wmo.55": "Heavy drizzle",
    "wmo.56": "Freezing drizzle",
    "wmo.57": "Freezing drizzle",
    "wmo.61": "Light rain",
    "wmo.63": "Rain",
    "wmo.65": "Heavy rain",
    "wmo.66": "Freezing rain",
    "wmo.67": "Freezing rain",
    "wmo.71": "Light snow",
    "wmo.73": "Snow",
    "wmo.75": "Heavy snow",
    "wmo.77": "Snow grains",
    "wmo.80": "Showers",
    "wmo.81": "Showers",
    "wmo.82": "Heavy showers",
    "wmo.85": "Snow showers",
    "wmo.86": "Snow showers",
    "wmo.95": "Thunderstorm",
    "wmo.96": "Thunderstorm, hail",
    "wmo.99": "Thunderstorm, hail",
  },
  el: {
    "weather.feels": "Αίσθηση {temp}",
    "weather.humidity": "Υγρασία {value}%",
    "weather.now": "Τώρα",
    "weather.sunrise": "Ανατολή",
    "weather.sunset": "Δύση",
    "weather.today": "Σήμερα",
    "weather.wind": "Άνεμος {value} {unit}",
    "wmo.0": "Αίθριος",
    "wmo.1": "Κυρίως αίθριος",
    "wmo.2": "Λίγα σύννεφα",
    "wmo.3": "Συννεφιά",
    "wmo.45": "Ομίχλη",
    "wmo.48": "Παγωμένη ομίχλη",
    "wmo.51": "Ελαφρύ ψιχάλισμα",
    "wmo.53": "Ψιχάλισμα",
    "wmo.55": "Έντονο ψιχάλισμα",
    "wmo.56": "Παγωμένο ψιχάλισμα",
    "wmo.57": "Παγωμένο ψιχάλισμα",
    "wmo.61": "Ασθενής βροχή",
    "wmo.63": "Βροχή",
    "wmo.65": "Ισχυρή βροχή",
    "wmo.66": "Παγωμένη βροχή",
    "wmo.67": "Παγωμένη βροχή",
    "wmo.71": "Ασθενής χιονόπτωση",
    "wmo.73": "Χιονόπτωση",
    "wmo.75": "Ισχυρή χιονόπτωση",
    "wmo.77": "Χιονόκοκκοι",
    "wmo.80": "Μπόρες",
    "wmo.81": "Μπόρες",
    "wmo.82": "Ισχυρές μπόρες",
    "wmo.85": "Χιονοπτώσεις",
    "wmo.86": "Χιονοπτώσεις",
    "wmo.95": "Καταιγίδα",
    "wmo.96": "Καταιγίδα με χαλάζι",
    "wmo.99": "Καταιγίδα με χαλάζι",
  },
};

export const useT = defineMessages(messages);
/** The same lookup outside components (tests, summaries built ahead). */
export const translate = (locale: Locale) => translator(messages, locale);
export type MessageKey = Parameters<ReturnType<typeof useT>>[0];
export type Translate = ReturnType<typeof useT>;

const WMO_CODES = new Set([0, 1, 2, 3, 45, 48, 51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96, 99]);

/** Weather condition label for a WMO code. */
export function wmoKey(code: number): MessageKey {
  return (WMO_CODES.has(code) ? `wmo.${code}` : "wmo.3") as MessageKey;
}
