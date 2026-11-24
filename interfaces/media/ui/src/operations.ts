import { operations } from "@shelter/sdk";
import type { MediaOperations } from "./types.gen";

/** Typed calls to the media interfaces' operations. */
export const media = operations<MediaOperations>();
