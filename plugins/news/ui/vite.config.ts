import { pluginUi } from "@shelter/sdk/vite";

export default pluginUi(import.meta.dirname, {
  pages: [
    {
      id: "news",
      title: { en: "News", el: "Ειδήσεις" },
      icon: "newspaper",
      guests: true,
    },
  ],
});
