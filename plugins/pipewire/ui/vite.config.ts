import { pluginUi } from "@shelter/sdk/vite";

export default pluginUi(import.meta.dirname, {
  pages: [
    { id: "bluetooth", title: "Bluetooth", icon: "bluetooth", guests: false },
  ],
});
