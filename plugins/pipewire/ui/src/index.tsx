// The pipewire plugin's UI: a card per audio output, and the page that adds Bluetooth devices.
import type { PluginUi } from "@shelter/sdk";
import { Bluetooth, Speaker } from "lucide-react";
import { AudioCard } from "./AudioCard";
import { BluetoothPage } from "./BluetoothPage";

export default {
  sizes: { audio_output: { min: [3, 2], default: [4, 3], max: [6, 5] } },
  icon: (entity) => (entity.type === "pipewire.bluetooth" ? Bluetooth : Speaker),
  card: ({ entity }) => <AudioCard entity={entity} />,
  page: ({ page }) => <BluetoothPage page={page} />,
} satisfies PluginUi;
