// What a plugin UI's module exports by default (architecture §8, docs/ui.md §7):
//
//     export default {
//       entities: {
//         "tapo.light": { sizes, icon: () => LightbulbIcon, tone: lightTone, card: LightCard, detail: LightDetail },
//       },
//       pages: [{ id: "library", view: Library }],
//     } satisfies PluginUi;
import type { Icon as IconType } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import type { Entity } from "./host";
import type { Tone } from "./tone";

/** An icon: a Phosphor component. A plugin imports the ones it draws from
 * `@phosphor-icons/react` and bundles them. */
export type { IconType };

/** Width and height in dashboard grid cells. */
export type Cells = readonly [w: number, h: number];

/** A card's sizes for one entity type. */
export interface CardSizes {
  min: Cells;
  default: Cells;
  max: Cells;
}

/** The size a card is drawn at, in cells. */
export interface CardSize {
  w: number;
  h: number;
}

/** `fixed` keeps one size whatever the dialog holds, for content that loads or changes
 * while it shows; `fit` takes the content's height. */
export type DialogSize = "fit" | "fixed";

/** How the shell draws an entity of one type. The shell calls each slot as a function, so
 * one that returns null gets the shell's fallback, as one left out does. The shell owns the
 * card's frame: name, icon, status, expand (U6). */
export interface EntityUi {
  /** Left out, the type is not offered on the dashboard. */
  sizes?: CardSizes;
  /** For the card frame and the catalog. */
  icon?(entity: Entity): IconType | null;
  /** What the entity is doing, as a colour and a level, for the card frame (docs/ui.md
   * U19); null when it does nothing to show. `hexTone` and `kelvinTone` make one. */
  tone?(entity: Entity): Tone | null;
  /** The card's body at `size`. Taller content scrolls inside the frame's body (docs/ui.md
   * §5). */
  card?(props: { entity: Entity; size: CardSize }): ReactNode;
  /** The entity's full controls, in the shell's ResponsiveDialog or the mini-player's
   * popover. Its presence adds the expand button. `close` closes what it is drawn in. */
  detail?(props: { entity: Entity; close(): void }): ReactNode;
  /** `fit` by default. */
  detailSize?: DialogSize;
}

/** One of the plugin's pages. The manifest gives its title, icon and `guests`
 * (`pluginUi`'s `pages`); the shell shows it while a connection of the plugin runs. */
export interface PageUi {
  id: string;
  /** `connection` is the id of the connection the page shows. */
  view(props: { connection: string }): ReactNode;
}

export interface PluginUi {
  /** By entity type id. The shell draws an entity with the entry of its first type that a
   * loaded UI registers. */
  entities?: Readonly<Record<string, EntityUi>>;
  pages?: readonly PageUi[];
}
