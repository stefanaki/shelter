import { pluginUi } from "@shelter/sdk/vite";

export default pluginUi(import.meta.dirname, {
  pages: [{ id: "automations", title: { en: "Automations", el: "Αυτοματισμοί" }, icon: "flow-arrow", guests: false }],
});
