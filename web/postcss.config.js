import { join } from "node:path";
import tailwind from "tailwindcss";

export default {
  plugins: [tailwind({ config: join(import.meta.dirname, "tailwind.config.ts") })],
};
