import { operations } from "@shelter/sdk";
import type { JellyfinOperations } from "./types.gen";

/** Typed calls to the library's operations. */
export const jellyfin = operations<JellyfinOperations>();
