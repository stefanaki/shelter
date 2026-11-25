import { mediaUi, STREAM_SOURCE } from "@shelter/media";
import type { PluginUi } from "@shelter/sdk";
import { CameraDetail } from "./CameraDetail";

export default {
  entities: {
    // The card is any stream source's; the detail adds the camera's status and photos.
    "webcam.camera": {
      ...mediaUi.entities[STREAM_SOURCE],
      detail: CameraDetail,
    },
  },
} satisfies PluginUi;
