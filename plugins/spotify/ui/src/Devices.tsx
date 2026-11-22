// The account's players, and moving playback to one of them (`spotify.activate`).
import {
  EmptyState,
  IconButton,
  List,
  ListRow,
  Section,
  isActive,
  playerValue,
  useAction,
  type EntityOut,
} from "@shelter/sdk";
import { ScreencastIcon, SpeakerHifiIcon } from "@phosphor-icons/react";
import { useT, type Translate } from "./i18n";

/** `players` are the live ones (`usePlayerPick`). */
export function Devices({ players, onMoved }: { players: readonly EntityOut[]; onMoved(player: string): void }) {
  const t = useT();
  const call = useAction();
  const move = (player: string) =>
    void call("spotify.activate", { player })
      .then(() => onMoved(player))
      .catch(() => undefined);
  return (
    <Section title={t("devices.title")}>
      {players.length === 0 ? <EmptyState icon={SpeakerHifiIcon} title={t("devices.none")} /> : null}
      {players.length > 0 ? (
        <List label={t("devices.title")}>
          {players.map((p) => (
            <ListRow
              key={p.id}
              title={p.name}
              meta={status(p, t)}
              actions={
                isActive(playerValue(p)) ? null : (
                  <IconButton icon={ScreencastIcon} label={t("devices.move")} onClick={() => move(p.id)} />
                )
              }
            />
          ))}
        </List>
      ) : null}
    </Section>
  );
}

function status(player: EntityOut, t: Translate): string {
  const v = playerValue(player);
  if (!v) return t("devices.off");
  if (!isActive(v)) return t("devices.idle");
  const where = v.state === "paused" ? t("devices.paused") : t("devices.playing");
  return [where, v.item?.title].filter(Boolean).join(" · ");
}
