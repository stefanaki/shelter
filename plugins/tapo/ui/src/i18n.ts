import { defineMessages } from "@shelter/sdk";

const messages = {
  en: {
    "light.brightness": "Brightness",
    "light.color": "Color",
    "light.colorTemp": "White",
    "light.effect": "Effect",
    "light.noEffect": "None",
    "light.off": "Off",
    "light.on": "On",
  },
  el: {
    "light.brightness": "Φωτεινότητα",
    "light.color": "Χρώμα",
    "light.colorTemp": "Λευκό",
    "light.effect": "Εφέ",
    "light.noEffect": "Κανένα",
    "light.off": "Σβηστό",
    "light.on": "Αναμμένο",
  },
};

export const useT = defineMessages(messages);

