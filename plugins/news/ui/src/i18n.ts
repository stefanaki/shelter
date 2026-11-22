// Messages, in en and el.
import { defineMessages } from "@shelter/sdk";

const messages = {
  en: {
    "news.all": "All",
    "news.empty": "No headlines yet",
    "news.groups": "Groups",
    "news.new": "New",
    "news.next": "Next",
    "news.noSummary": "The feed sends no summary.",
    "news.previous": "Previous",
    "news.read": "Read the article",
    "news.newCount": "{n} new",
    "time.now": "now",
    "time.minutes": "{n} min",
    "time.hours": "{n} h",
    "time.days": "{n} d",
  },
  el: {
    "news.all": "Όλα",
    "news.empty": "Καμία είδηση ακόμα",
    "news.groups": "Ομάδες",
    "news.new": "Νέο",
    "news.next": "Επόμενο",
    "news.noSummary": "Η πηγή δεν δίνει περίληψη.",
    "news.previous": "Προηγούμενο",
    "news.read": "Διαβάστε το άρθρο",
    "news.newCount": "Νέα: {n}",
    "time.now": "τώρα",
    "time.minutes": "{n} λεπ.",
    "time.hours": "{n} ώρ.",
    "time.days": "{n} ημ.",
  },
};

export const useT = defineMessages(messages);
export type Translate = ReturnType<typeof useT>;
