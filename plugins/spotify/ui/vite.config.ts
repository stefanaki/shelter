import { pluginUi } from "@shelter/sdk/vite";
import { PAGES } from "./src/pages.ts";

export default pluginUi(import.meta.dirname, { pages: PAGES });
