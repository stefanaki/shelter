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
 * card's frame: name, icon, status, expand. */
export interface EntityUi {
  /** Left out, the type is not offered on the dashboard. */
  sizes?: CardSizes;
  /** For the card frame and the catalog. */
  icon?(entity: Entity): IconType | null;
  /** What the entity is doing, as a colour or an alarm's or a warning's signal, and a level,
   * for the card frame alone (a dashboard's or a chat's card); null when it does nothing to
   * show, or when off, idle or not known. `hexTone`, `kelvinTone`, `powerTone` and
   * `signalTone` make one. */
  tone?(entity: Entity): Tone | null;
  /** The card's body fills the space it is given and has no height of its own (a live
   * picture). Where a card is sized to its content (the chat), such a card takes its
   * default size's cells instead. */
  fill?: boolean;
  /** The card's body at `size`. Taller content scrolls inside the frame's body (docs/ui.md
   * §5). */
  card?(props: { entity: Entity; size: CardSize }): ReactNode;
  /** The entity's full controls, in the shell's ResponsiveDialog or the mini-player's
   * popover. Its presence adds the expand button. `close` closes what it is drawn in. `at`
   * is the place it was opened at (`DetailLink`), which its `Place` of that name shows;
   * null for its top. */
  detail?(props: {
    entity: Entity;
    close(): void;
    at: string | null;
  }): ReactNode;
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
