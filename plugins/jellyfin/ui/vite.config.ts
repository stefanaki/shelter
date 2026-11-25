import { pluginUi } from "@shelter/sdk/vite";

export default pluginUi(import.meta.dirname, {
  pages: [
    { id: "library", title: "Jellyfin", icon: "film-strip", guests: true },
  ],
});
