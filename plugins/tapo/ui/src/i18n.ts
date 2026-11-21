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
    "light.power": "Power",
  },
  el: {
    "light.brightness": "Φωτεινότητα",
    "light.color": "Χρώμα",
    "light.colorTemp": "Λευκό",
    "light.effect": "Εφέ",
    "light.noEffect": "Κανένα",
    "light.off": "Σβηστό",
    "light.on": "Αναμμένο",
    "light.power": "Ενεργοποίηση",
  },
};

export const useT = defineMessages(messages);

