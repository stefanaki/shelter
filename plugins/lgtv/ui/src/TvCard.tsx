// The TV's card: power, volume, playback, apps and inputs, and a remote pad (not on the TV
// itself: it has its own remote).
import {
  AudioLines,
  Captions,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  FastForward,
  History,
  House,
  Info,
  LayoutList,
  LogIn,
  Minus,
  Pause,
  Play,
  Plus,
  Rewind,
  SlidersHorizontal,
  Square,
  Undo2,
  Volume2,
  VolumeX,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  CardShell,
  Chips,
  Pressable,
  Slider,
  stateOf,
  useAction,
  useSurface,
  type EntityOut,
  type Television,
} from "@shelter/sdk";
import { useState } from "react";
import { useT } from "./i18n";
import css from "./tv.module.css";

/** Our own TV app, listed first so it's always one tap away. */
export const SHELTER_APP = "org.shelter.tv";
const LIVE_TV = "com.webos.app.livetv";
const MORE = "__more";

export function TvCard({ entity, maxApps = 12 }: { entity: EntityOut; maxApps?: number }) {
  const t = useT();
  const onTv = useSurface() === "tv";
  const call = useAction();
  const [allApps, setAllApps] = useState(false);
  const v = stateOf<Television>(entity);
  if (!v) return null;
  const disabled = entity.state?.status === "offline";
  const can = (c: string) => entity.capabilities.includes(c);
  const apps = appList(v, allApps ? Infinity : maxApps);
  const hiddenApps = (v.apps?.length ?? 0) - apps.length;
  const inputs = (v.inputs ?? []).filter((i) => i.connected || i.id === v.input);

  const run = (action: string, args: Record<string, unknown>, patch?: Partial<Television>) =>
    void call(
      action,
      { tv: entity.id, ...args },
      patch ? { entityId: entity.id, patch } : undefined,
    ).catch(() => undefined);

  const power = () => run("tv.power", { on: !v.on }, { on: !v.on });
  const launch = (app: string) =>
    run("tv.open", { app }, { app, app_name: apps.find((a) => a.id === app)?.name ?? app });
  const step = (up: boolean) =>
    run(
      "tv.remote",
      { command: up ? "volume_up" : "volume_down" },
      v.volume != null ? { volume: clamp(v.volume + (up ? 1 : -1)) } : undefined,
    );
  const press = (command: string) => run("tv.remote", { command });
  const liveTv = v.app === LIVE_TV;

  const subtitle = v.on
    ? [
        v.app_name ? t("tv.watching", { app: v.app_name }) : t("tv.on"),
        v.muted ? t("tv.muted") : v.volume != null ? t("tv.volume", { volume: v.volume }) : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : t("tv.off");

  return (
    <CardShell
      entity={entity}
      className={v.on ? "tv on" : "tv"}
      subtitle={subtitle}
      action={
        can("power") && (
          <Pressable className="button" active={v.on} disabled={disabled} onPress={power}>
            {v.on ? t("tv.turnOff") : t("tv.turnOn")}
          </Pressable>
        )
      }
    >
      {v.on && can("volume") && v.volume != null && (
        <Slider
          label={t("tv.volumeLabel")}
          value={v.volume}
          min={0}
          max={100}
          step={1}
          disabled={disabled}
          onCommit={(level) => run("tv.remote", { volume: level }, { volume: level })}
        />
      )}
      {v.on && (can("volume") || can("mute")) && (
        <div className={css.tvRow} role="group" aria-label={t("tv.volumeLabel")}>
          {can("volume") && (
            <>
              <IconButton
                icon={Minus}
                label={t("tv.volumeDown")}
                repeat
                disabled={disabled}
                onPress={() => step(false)}
              />
              <IconButton
                icon={Plus}
                label={t("tv.volumeUp")}
                repeat
                disabled={disabled}
                onPress={() => step(true)}
              />
            </>
          )}
          {can("mute") && (
            <IconButton
              icon={v.muted ? VolumeX : Volume2}
              label={v.muted ? t("tv.unmute") : t("tv.mute")}
              active={v.muted ?? false}
              disabled={disabled}
              onPress={() =>
                run("tv.remote", { command: v.muted ? "unmute" : "mute" }, { muted: !v.muted })
              }
            />
          )}
        </div>
      )}
      {v.on && can("media") && (
        <div className={`${css.tvRow} wrap`} role="group" aria-label={t("tv.playback")}>
          {(
            [
              ["rewind", Rewind, t("tv.rewind")],
              ["play", Play, t("tv.play")],
              ["pause", Pause, t("tv.pause")],
              ["stop", Square, t("tv.stop")],
              ["fast_forward", FastForward, t("tv.fastForward")],
              ["subtitles", Captions, t("tv.subtitles")],
              ["audio_track", AudioLines, t("tv.audioTrack")],
            ] as const
          ).map(([command, icon, label]) => (
            <IconButton
              key={command}
              icon={icon}
              label={label}
              disabled={disabled}
              onPress={() => press(command)}
            />
          ))}
        </div>
      )}
      {/* On the TV itself the real remote does this. */}
      {v.on && can("remote") && !onTv && <RemotePad disabled={disabled} press={press} />}
      {v.on && apps.length > 0 && can("app_launch") && (
        <Chips
          label={t("tv.apps")}
          choices={[
            ...apps.map((a) => ({ id: a.id, label: a.name })),
            ...(hiddenApps > 0
              ? [{ id: MORE, label: t("tv.moreApps", { count: hiddenApps }) }]
              : []),
            ...(allApps ? [{ id: MORE, label: t("tv.fewerApps") }] : []),
          ]}
          selected={v.app ?? null}
          disabled={disabled}
          onSelect={(id) => (id === MORE ? setAllApps(!allApps) : launch(id))}
        />
      )}
      {v.on && can("input") && inputs.length > 0 && (
        <Chips
          label={t("tv.inputs")}
          choices={inputs.map((i) => ({ id: i.id, label: i.name }))}
          selected={v.input ?? null}
          disabled={disabled}
          onSelect={(input) => run("tv.open", { input }, { input })}
        />
      )}
      {v.on && can("channels") && liveTv && (
        <div className={css.tvRow} role="group" aria-label={t("tv.channels")}>
          <IconButton
            icon={Minus}
            label={t("tv.channelDown")}
            disabled={disabled}
            onPress={() => press("channel_down")}
          />
          <span className={css.tvRowLabel}>{t("tv.channels")}</span>
          <IconButton
            icon={Plus}
            label={t("tv.channelUp")}
            disabled={disabled}
            onPress={() => press("channel_up")}
          />
        </div>
      )}
      {/* Digits and color keys matter on Live TV (channel numbers, teletext). */}
      {v.on && can("remote") && liveTv && !onTv && (
        <LiveTvKeys disabled={disabled} press={press} />
      )}
    </CardShell>
  );
}

const DIGITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"];
const COLORS = ["red", "green", "yellow", "blue"] as const;

function LiveTvKeys({ disabled, press }: { disabled: boolean; press(command: string): void }) {
  const t = useT();
  return (
    <>
      <div className={`${css.tvRow} wrap`} role="group" aria-label={t("tv.digits")}>
        {DIGITS.map((d) => (
          <Pressable key={d} className={`button ${css.key}`} disabled={disabled} onPress={() => press(d)}>
            {d}
          </Pressable>
        ))}
      </div>
      <div className={css.tvRow} role="group" aria-label={t("tv.colorKeys")}>
        {COLORS.map((c) => (
          <Pressable
            key={c}
            className={`button ${css.key} ${css.color} ${c}`}
            label={t(`tv.${c}`)}
            disabled={disabled}
            onPress={() => press(c)}
          >
            <span className={css.dot} />
          </Pressable>
        ))}
      </div>
    </>
  );
}

const ARROWS = new Set(["up", "down", "left", "right"]);

function RemotePad({ disabled, press }: { disabled: boolean; press(command: string): void }) {
  const t = useT();
  const key = (command: string, icon: LucideIcon, label: string, className?: string) => (
    <IconButton
      icon={icon}
      label={label}
      className={className}
      repeat={ARROWS.has(command)}
      disabled={disabled}
      onPress={() => press(command)}
    />
  );
  return (
    <div className={css.tvRemote} role="group" aria-label={t("tv.remote")}>
      <div className={css.tvDpad}>
        {key("up", ChevronUp, t("tv.up"), "up")}
        {key("left", ChevronLeft, t("tv.left"), "left")}
        <Pressable
          className="button ok"
          label={t("tv.ok")}
          disabled={disabled}
          onPress={() => press("ok")}
        >
          OK
        </Pressable>
        {key("right", ChevronRight, t("tv.right"), "right")}
        {key("down", ChevronDown, t("tv.down"), "down")}
      </div>
      <div className={css.tvRemoteSide}>
        {key("back", Undo2, t("tv.back"))}
        {key("exit", X, t("tv.exit"))}
        {key("home", House, t("tv.home"))}
        {key("recent", History, t("tv.recent"))}
        {key("source", LogIn, t("tv.source"))}
        {key("settings", SlidersHorizontal, t("tv.settings"))}
        {key("info", Info, t("tv.info"))}
        {key("guide", LayoutList, t("tv.guide"))}
      </div>
    </div>
  );
}

function IconButton(props: {
  icon: LucideIcon;
  label: string;
  onPress(): void;
  disabled?: boolean;
  active?: boolean;
  className?: string;
  repeat?: boolean;
}) {
  return (
    <Pressable
      className={`button icon ${props.className ?? ""}`}
      label={props.label}
      repeat={props.repeat}
      active={props.active}
      disabled={props.disabled}
      onPress={props.onPress}
    >
      <props.icon size="1.25em" aria-hidden />
    </Pressable>
  );
}

/** Shelter first, then the TV's order; Shelter is kept even past `max`. */
export function appList(v: Television, max: number) {
  const all = v.apps ?? [];
  const ours = all.filter((a) => a.id === SHELTER_APP);
  return [...ours, ...all.filter((a) => a.id !== SHELTER_APP)].slice(0, max);
}

const clamp = (n: number) => Math.min(100, Math.max(0, n));
