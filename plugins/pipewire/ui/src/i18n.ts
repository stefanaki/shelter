import { defineMessages } from "@shelter/sdk";

const messages = {
  en: {
    "audio.active": "Playing here",
    "audio.connected": "Connected",
    "audio.connecting": "Connecting…",
    "audio.connection": "Connection",
    "audio.disconnect": "Disconnect",
    "audio.inUse": "In use",
    "audio.mute": "Mute",
    "audio.notConnected": "Not connected",
    "audio.use": "Use",
    "audio.via.bluetooth": "Bluetooth",
    "audio.via.wired": "Cable",
    "audio.volume": "Volume",
  },
  el: {
    "audio.active": "Παίζει εδώ",
    "audio.connected": "Συνδεδεμένο",
    "audio.connecting": "Σύνδεση…",
    "audio.connection": "Σύνδεση",
    "audio.disconnect": "Αποσύνδεση",
    "audio.inUse": "Σε χρήση",
    "audio.mute": "Σίγαση",
    "audio.notConnected": "Αποσυνδεδεμένο",
    "audio.use": "Χρήση",
    "audio.via.bluetooth": "Bluetooth",
    "audio.via.wired": "Καλώδιο",
    "audio.volume": "Ένταση",
  },
};

export const useT = defineMessages(messages);
export type MessageKey = Parameters<ReturnType<typeof useT>>[0];
