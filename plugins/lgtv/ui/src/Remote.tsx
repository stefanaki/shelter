// The TV's detail: the physical remote's layout, centred (docs/ui.md §11), then the apps and
// inputs to open and, on Live TV, the number keys.
import {
  Button,
  Choices,
  DPad,
  IconButton,
  Inline,
  Rocker,
  Section,
  Stack,
  type EntityOut,
  type IconType,
  type Television,
} from "@shelter/sdk";
import { ArrowUUpLeft, ClosedCaptioning, FastForward, GearSix, House, Info, ListBullets, Pause, Play, Power, Rewind, SignIn, SpeakerHigh, SpeakerX, Stop, Waveform, X } from "@phosphor-icons/react";
import { useState } from "react";
import { useT, type MessageKey } from "./i18n";
import { appList, LIVE_TV, useArrowKeys, useTv } from "./tv";

const MORE = "__more";
const MAX_APPS = 12;
const DIGITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"];

type Key = readonly [command: string, icon: IconType, label: MessageKey];

const NAVIGATION: readonly Key[] = [
  ["back", ArrowUUpLeft, "tv.back"],
  ["home", House, "tv.home"],
  ["settings", GearSix, "tv.settings"],
];
const PLAYBACK: readonly Key[] = [
  ["rewind", Rewind, "tv.rewind"],
  ["play", Play, "tv.play"],
  ["pause", Pause, "tv.pause"],
  ["stop", Stop, "tv.stop"],
  ["fast_forward", FastForward, "tv.fastForward"],
];
const EXTRAS: readonly Key[] = [
  ["subtitles", ClosedCaptioning, "tv.subtitles"],
  ["audio_track", Waveform, "tv.audioTrack"],
  ["info", Info, "tv.info"],
  ["guide", ListBullets, "tv.guide"],
  ["exit", X, "tv.exit"],
];

export function Remote({ entity }: { entity: EntityOut }) {
  const t = useT();
  const tv = useTv(entity);
  const arrows = useArrowKeys();
  const { v, can, offline } = tv;
  if (!v) return null;
  const disabled = offline || !v.on;
  const keys = (row: readonly Key[]) =>
    row.map(([command, icon, label]) => (
      <IconButton key={command} icon={icon} label={t(label)} size="lg" disabled={disabled} onClick={() => tv.press(command)} />
    ));

  return (
    <Stack gap={6}>
      <Stack gap={4} align="center">
        <Inline gap={6} justify="center">
          {can("power") && (
            <IconButton icon={Power} label={t("tv.power")} size="lg" pressed={v.on} disabled={offline} onClick={tv.power} />
          )}
          {can("mute") && (
            <IconButton
              icon={v.muted ? SpeakerX : SpeakerHigh}
              label={t("tv.mute")}
              size="lg"
              pressed={!!v.muted}
              disabled={disabled}
              onClick={tv.mute}
            />
          )}
          {can("remote") && (
            <IconButton icon={SignIn} label={t("tv.input")} size="lg" disabled={disabled} onClick={() => tv.press("source")} />
          )}
        </Inline>
        <Inline gap={4} justify="center">
          {can("volume") && (
            <Rocker
              label={t("tv.vol")}
              keys={{ up: t("tv.volumeUp"), down: t("tv.volumeDown") }}
              disabled={disabled}
              onPress={(key) => tv.step(key === "up")}
            />
          )}
          {can("remote") && <DPad label={t("tv.arrows")} keys={arrows} disabled={disabled} onPress={tv.press} />}
          {can("channels") && (
            <Rocker
              label={t("tv.ch")}
              keys={{ up: t("tv.channelUp"), down: t("tv.channelDown") }}
              disabled={disabled}
              onPress={(key) => tv.press(key === "up" ? "channel_up" : "channel_down")}
            />
          )}
        </Inline>
        {can("remote") && <Inline justify="center">{keys(NAVIGATION)}</Inline>}
        {can("media") && <Inline justify="center">{keys(PLAYBACK)}</Inline>}
        {can("remote") && <Inline justify="center">{keys(EXTRAS)}</Inline>}
      </Stack>
      {v.on && <Launchers entity={entity} v={v} disabled={offline} />}
    </Stack>
  );
}

function Launchers({ entity, v, disabled }: { entity: EntityOut; v: Television; disabled: boolean }) {
  const t = useT();
  const tv = useTv(entity);
  const [allApps, setAllApps] = useState(false);
  const apps = appList(v, allApps ? Infinity : MAX_APPS);
  const hidden = (v.apps?.length ?? 0) - apps.length;
  const inputs = (v.inputs ?? []).filter((i) => i.connected || i.id === v.input);
  return (
    <>
      {tv.can("app_launch") && apps.length > 0 && (
        <Section title={t("tv.apps")}>
          <Choices
            label={t("tv.apps")}
            choices={[
              ...apps.map((a) => ({ id: a.id, label: a.name })),
              ...(hidden > 0 ? [{ id: MORE, label: t("tv.moreApps", { count: hidden }) }] : []),
              ...(allApps ? [{ id: MORE, label: t("tv.fewerApps") }] : []),
            ]}
            selected={v.app ?? null}
            disabled={disabled}
            onSelect={(id) => (id === MORE ? setAllApps(!allApps) : tv.openApp(id, apps.find((a) => a.id === id)?.name ?? id))}
          />
        </Section>
      )}
      {tv.can("input") && inputs.length > 0 && (
        <Section title={t("tv.inputs")}>
          <Choices
            label={t("tv.inputs")}
            choices={inputs.map((i) => ({ id: i.id, label: i.name }))}
            selected={v.input ?? null}
            disabled={disabled}
            onSelect={tv.openInput}
          />
        </Section>
      )}
      {/* Channel numbers matter on Live TV only. */}
      {tv.can("remote") && v.app === LIVE_TV && (
        <Section title={t("tv.digits")}>
          <Inline gap={2} wrap>
            {DIGITS.map((d) => (
              <Button key={d} variant="outline" size="sm" disabled={disabled} onClick={() => tv.press(d)}>
                {d}
              </Button>
            ))}
          </Inline>
        </Section>
      )}
    </>
  );
}
