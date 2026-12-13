import { mediaUi, STREAM_SOURCE } from "@shelter/media";
import type { PluginUi } from "@shelter/sdk";
import { CameraDetail } from "./CameraDetail";
import { cameraTone } from "./tone";

export default {
  entities: {
    // The card is any stream source's; the detail adds the camera's status and photos.
    "webcam.camera": {
      ...mediaUi.entities[STREAM_SOURCE],
      tone: cameraTone,
      detail: CameraDetail,
    },
  },
} satisfies PluginUi;
