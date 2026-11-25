import { pluginUi } from "@shelter/sdk/vite";

export default pluginUi(import.meta.dirname, {
  pages: [
    {
      id: "cluster",
      title: { en: "Cluster", el: "Cluster" },
      icon: "hard-drives",
      guests: true,
    },
  ],
});
