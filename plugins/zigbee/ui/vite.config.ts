import { pluginUi } from "@shelter/sdk/vite";

export default pluginUi(import.meta.dirname, {
  pages: [
    {
      id: "devices",
      title: { en: "Devices", el: "Συσκευές" },
      icon: "cpu",
      guests: false,
    },
    {
      id: "pairing",
      title: { en: "Pairing", el: "Σύζευξη" },
      icon: "plugs-connected",
      guests: false,
    },
    {
      id: "groups",
      title: { en: "Groups and bindings", el: "Ομάδες και δεσμεύσεις" },
      icon: "circles-four",
      guests: false,
    },
    {
      id: "network",
      title: { en: "Network map", el: "Χάρτης δικτύου" },
      icon: "graph",
      guests: false,
    },
  ],
});
