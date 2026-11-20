/* v1's generated hub types, frozen (shelter v1 at 4dc737e). For the parts of the shell that
 * the v2 hub does not offer yet: each slice that moves a part to v2 removes its types here.
 * Import them from "@shelter/sdk/v1". */

/**
 * Web Push: the hub's key to subscribe with, and this device's subscriptions.
 *
 * This interface was referenced by `ShelterApi`'s JSON-Schema
 * via the `definition` "PushInfoOut".
 */
export interface PushInfoOut {
  public_key: string;
  subscribed: number;
}
