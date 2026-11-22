// The pipewire plugin's UI: a card per audio output, by size, with every output in its
// detail; and the page that adds Bluetooth devices.
import type { PluginUi } from "@shelter/sdk";
import { BluetoothIcon, SpeakerHifiIcon } from "@phosphor-icons/react";
import { BluetoothPage } from "./BluetoothPage";
import { OUTPUT, OutputCard, OutputDetail } from "./Output";

export default {
  sizes: { [OUTPUT]: { min: [2, 2], default: [4, 2], max: [4, 3] } },
  icon: (entity) => (entity.type === "pipewire.bluetooth" ? BluetoothIcon : SpeakerHifiIcon),
  card: ({ entity, size }) => (entity.type === OUTPUT ? <OutputCard entity={entity} size={size} /> : null),
  detail: ({ entity }) => (entity.type === OUTPUT ? <OutputDetail entity={entity} /> : null),
  page: ({ page }) => <BluetoothPage page={page} />,
} satisfies PluginUi;
