import { outputTone } from "@shelter/media";
import { Page, type PluginUi } from "@shelter/sdk";
import { BluetoothIcon, SpeakerHifiIcon } from "@phosphor-icons/react";
import { BluetoothPage } from "./BluetoothPage";
import { OutputCard, OutputDetail } from "./OutputCard";

export default {
  entities: {
    "pipewire.output": {
      sizes: { min: [2, 2], default: [4, 2], max: [4, 3] },
      icon: () => SpeakerHifiIcon,
      tone: outputTone,
      card: OutputCard,
      detail: OutputDetail,
    },
    "pipewire.bluetooth": { icon: () => BluetoothIcon },
  },
  pages: [
    {
      id: "bluetooth",
      view: ({ connection }) => (
        <Page width="content">
          <BluetoothPage connection={connection} />
        </Page>
      ),
    },
  ],
} satisfies PluginUi;
