import { signalTone, stateOf, type Entity, type Tone } from "@shelter/sdk";
import type { CameraState } from "./types.gen";

/** A warning while it cannot send its picture. Live means nothing on its card: the card
 * itself watches, so the camera streams whenever the card shows. */
export function cameraTone(entity: Entity): Tone | null {
  return stateOf<CameraState>(entity)?.error ? signalTone("warning") : null;
}
