import { media, type MediaItem } from "@shelter/media";
import { hostState } from "@shelter/sdk";
import { createContext, useContext } from "react";
import { useT } from "./i18n";

/** The player the page's picker chose, which every Play plays on. */
export const PlayerContext = createContext<string | null>(null);

/** Plays an item on the chosen player, from where it was left unless `resume` is false.
 * With no player chosen, it says to choose one: a click never goes unanswered (U23). */
export function usePlay(): (item: MediaItem, resume?: boolean) => void {
  const t = useT();
  const player = useContext(PlayerContext);
  return (item, resume = true) => {
    if (!player) {
      hostState().notify(t("jf.noPlayer"));
      return;
    }
    void media
      .call(player, "media.player.play", { item: item.id, resume })
      .catch(() => undefined);
  };
}
