import { pluginUi } from "@shelter/sdk/vite";
import { PAGES } from "./src/pages";

export default pluginUi(import.meta.dirname, { pages: PAGES });
