// The TV's detail: the physical remote's layout, centred (docs/ui.md §11), then the apps and
// inputs to open and, on Live TV, the number keys.
import { DPad, Rocker } from "@shelter/media";
import {
  Button,
  Choices,
  IconButton,
  Inline,
  Section,
  Stack,
  type Entity,
  type IconType,
} from "@shelter/sdk";
import {
  ArrowUUpLeftIcon,
  ClosedCaptioningIcon,
  FastForwardIcon,
  GearSixIcon,
  HouseIcon,
  InfoIcon,
  ListBulletsIcon,
  PauseIcon,
  PlayIcon,
  PowerIcon,
  RewindIcon,
  SignInIcon,
  SpeakerHighIcon,
  SpeakerXIcon,
  StopIcon,
  WaveformIcon,
  XIcon,
} from "@phosphor-icons/react";
import { useState } from "react";
import { useT, type MessageKey } from "./i18n";
import { appList, LIVE_TV, useArrowKeys, useTv, type Command } from "./tv";
import type { LgTvState } from "./types.gen";

const MORE = "__more";
const MAX_APPS = 12;
const DIGITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"] as const;

type Key = readonly [command: Command, icon: IconType, label: MessageKey];

const NAVIGATION: readonly Key[] = [
  ["back", ArrowUUpLeftIcon, "tv.back"],
  ["home", HouseIcon, "tv.home"],
  ["settings", GearSixIcon, "tv.settings"],
];
const PLAYBACK: readonly Key[] = [
  ["rewind", RewindIcon, "tv.rewind"],
  ["play", PlayIcon, "tv.play"],
  ["pause", PauseIcon, "tv.pause"],
  ["stop", StopIcon, "tv.stop"],
  ["fast_forward", FastForwardIcon, "tv.fastForward"],
];
const EXTRAS: readonly Key[] = [
  ["subtitles", ClosedCaptioningIcon, "tv.subtitles"],
  ["audio_track", WaveformIcon, "tv.audioTrack"],
  ["info", InfoIcon, "tv.info"],
  ["guide", ListBulletsIcon, "tv.guide"],
  ["exit", XIcon, "tv.exit"],
];

export function TvDetail({ entity }: { entity: Entity }) {
  const t = useT();
  const tv = useTv(entity);
  const arrows = useArrowKeys();
  const { v, offline } = tv;
  if (!v) return null;
  const disabled = offline || !v.on;
  const keys = (row: readonly Key[]) =>
    row.map(([command, icon, label]) => (
      <IconButton
        key={command}
        icon={icon}
        label={t(label)}
        size="lg"
        disabled={disabled}
        onClick={() => tv.press(command)}
      />
    ));

  return (
    <Stack gap={6}>
      <Stack gap={4} align="center">
        <Inline gap={6} justify="center">
          <IconButton
            icon={PowerIcon}
            label={t("tv.power")}
            size="lg"
            pressed={v.on}
            disabled={offline}
            onClick={tv.power}
          />
          {v.muted != null && (
            <IconButton
              icon={v.muted ? SpeakerXIcon : SpeakerHighIcon}
              label={t("tv.mute")}
              size="lg"
              pressed={v.muted}
              disabled={disabled}
              onClick={tv.mute}
            />
          )}
          <IconButton
            icon={SignInIcon}
            label={t("tv.input")}
            size="lg"
            disabled={disabled}
            onClick={() => tv.press("source")}
          />
        </Inline>
        <Inline gap={4} justify="center">
          {v.volume != null && (
            <Rocker
              label={t("tv.vol")}
              keys={{ up: t("tv.volumeUp"), down: t("tv.volumeDown") }}
              disabled={disabled}
              onPress={(key) => tv.step(key === "up")}
            />
          )}
          <DPad
            label={t("tv.arrows")}
            keys={arrows}
            disabled={disabled}
            onPress={tv.press}
          />
          <Rocker
            label={t("tv.ch")}
            keys={{ up: t("tv.channelUp"), down: t("tv.channelDown") }}
            disabled={disabled}
            onPress={(key) =>
              tv.press(key === "up" ? "channel_up" : "channel_down")
            }
          />
        </Inline>
        <Inline justify="center">{keys(NAVIGATION)}</Inline>
        <Inline justify="center">{keys(PLAYBACK)}</Inline>
        <Inline justify="center">{keys(EXTRAS)}</Inline>
      </Stack>
      {v.on && <Launchers entity={entity} v={v} disabled={offline} />}
    </Stack>
  );
}

function Launchers({
  entity,
  v,
  disabled,
}: {
  entity: Entity;
  v: LgTvState;
  disabled: boolean;
}) {
  const t = useT();
  const tv = useTv(entity);
  const [allApps, setAllApps] = useState(false);
  const apps = appList(v, allApps ? Infinity : MAX_APPS);
  const hidden = (v.apps?.length ?? 0) - apps.length;
  const inputs = (v.inputs ?? []).filter(
    (i) => i.connected || i.id === v.input,
  );
  return (
    <>
      {apps.length > 0 && (
        <Section title={t("tv.apps")}>
          <Choices
            label={t("tv.apps")}
            choices={[
              ...apps.map((a) => ({ id: a.id, label: a.name })),
              ...(hidden > 0
                ? [{ id: MORE, label: t("tv.moreApps", { count: hidden }) }]
                : []),
              ...(allApps ? [{ id: MORE, label: t("tv.fewerApps") }] : []),
            ]}
            selected={v.app ?? null}
            disabled={disabled}
            onSelect={(id) =>
              id === MORE
                ? setAllApps(!allApps)
                : tv.openApp(id, apps.find((a) => a.id === id)?.name ?? id)
            }
          />
        </Section>
      )}
      {inputs.length > 0 && (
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
      {v.app === LIVE_TV && (
        <Section title={t("tv.digits")}>
          <Inline gap={2} wrap>
            {DIGITS.map((d) => (
              <Button
                key={d}
                variant="outline"
                size="sm"
                disabled={disabled}
                onClick={() => tv.press(d)}
              >
                {d}
              </Button>
            ))}
          </Inline>
        </Section>
      )}
    </>
  );
}
