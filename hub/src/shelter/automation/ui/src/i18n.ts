import { defineMessages, translator, type Locale } from "@shelter/sdk";

const messages = {
  en: {
    "auto.automations": "Automations",
    "auto.back": "Automations",
    "auto.byHand": "by hand",
    "auto.delete": "Delete",
    "auto.deleteConfirm": "Delete {name}?",
    "auto.enabled": "On",
    "auto.justNow": "just now",
    "auto.last": "ran {when}",
    "auto.never": "never ran",
    "auto.next": "next {when}",
    "auto.noAutomations":
      "No automations yet. An automation runs steps by itself: at a time, at sunset, or when something changes.",
    "auto.noRuns": "It hasn't run yet.",
    "auto.noScenes": "No scenes yet. A scene is a list of steps run with one tap, like Movie night.",
    "auto.notFound": "Not found. It may have been deleted.",
    "auto.outcome.failed": "Didn't work",
    "auto.outcome.ok": "Worked",
    "auto.outcome.partial": "Some steps failed",
    "auto.runNow": "Run now",
    "auto.runs": "Last runs",
    "auto.scenes": "Scenes",
    "auto.title": "Automations",
    "auto.wait": "Wait {seconds} s",
    "scene.failed": "Didn't work: {error}",
    "scene.partial": "Some steps failed: {error}",
    "scene.ran": "Ran {when}",
    "scene.run": "Run",
    "scene.running": "Running…",
    "scene.step": "1 step",
    "scene.steps": "{count} steps",
  },
  el: {
    "auto.automations": "Αυτοματισμοί",
    "auto.back": "Αυτοματισμοί",
    "auto.byHand": "με το χέρι",
    "auto.delete": "Διαγραφή",
    "auto.deleteConfirm": "Διαγραφή: {name};",
    "auto.enabled": "Ενεργός",
    "auto.justNow": "μόλις τώρα",
    "auto.last": "εκτελέστηκε {when}",
    "auto.never": "δεν έχει εκτελεστεί",
    "auto.next": "επόμενη {when}",
    "auto.noAutomations":
      "Κανένας αυτοματισμός ακόμα. Ένας αυτοματισμός τρέχει βήματα μόνος του: σε μια ώρα, στη δύση ή όταν κάτι αλλάξει.",
    "auto.noRuns": "Δεν έχει εκτελεστεί ακόμα.",
    "auto.noScenes":
      "Καμία σκηνή ακόμα. Μια σκηνή είναι μια σειρά βημάτων που τρέχει με ένα πάτημα, όπως «Βραδιά ταινίας».",
    "auto.notFound": "Δεν βρέθηκε. Ίσως διαγράφηκε.",
    "auto.outcome.failed": "Δεν έγινε",
    "auto.outcome.ok": "Έγινε",
    "auto.outcome.partial": "Κάποια βήματα απέτυχαν",
    "auto.runNow": "Εκτέλεση τώρα",
    "auto.runs": "Τελευταίες εκτελέσεις",
    "auto.scenes": "Σκηνές",
    "auto.title": "Αυτοματισμοί",
    "auto.wait": "Αναμονή {seconds} δ.",
    "scene.failed": "Δεν έγινε: {error}",
    "scene.partial": "Κάποια βήματα απέτυχαν: {error}",
    "scene.ran": "Εκτελέστηκε {when}",
    "scene.run": "Εκτέλεση",
    "scene.running": "Εκτελείται…",
    "scene.step": "1 βήμα",
    "scene.steps": "{count} βήματα",
  },
};

export const useT = defineMessages(messages);
/** The same lookup outside components (tests). */
export const translate = (locale: Locale) => translator(messages, locale);
export type MessageKey = Parameters<ReturnType<typeof useT>>[0];
export type Translate = ReturnType<typeof useT>;
