// The webcam's UI: a still on small cards, the live picture from the default size; the
// detail and the page add the status and photos. The hub serves the stream.
import { VideoView, type PluginUi } from "@shelter/sdk";
import { VideoCamera } from "@phosphor-icons/react";
import { Camera, CameraPage } from "./Camera";

/** From this size a card plays the live picture; smaller ones show a still. */
const LIVE_FROM = { w: 4, h: 3 };

export default {
  sizes: { video: { min: [3, 2], default: [LIVE_FROM.w, LIVE_FROM.h], max: [8, 6] } },
  icon: () => VideoCamera,
  card: ({ entity, size }) => <VideoView entity={entity} fill still={size.w < LIVE_FROM.w || size.h < LIVE_FROM.h} />,
  detail: ({ entity }) => <Camera entity={entity} />,
  page: ({ page }) => <CameraPage page={page} />,
} satisfies PluginUi;
