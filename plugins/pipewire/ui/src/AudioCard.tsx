// An audio output's card (speakers, a headset): use it, pick its connection, volume and mute.
import { type AudioOutput, CardShell, Chips, cx, type EntityOut, Pressable, Slider, stateOf, useAction } from "@shelter/sdk";
import { useState } from "react";
import { useT, type MessageKey } from "./i18n";

export function AudioCard({ entity }: { entity: EntityOut }) {
  const t = useT();
  const call = useAction();
  // The connection being switched to while the hub works: Bluetooth takes seconds.
  const [pending, setPending] = useState<string | null>(null);
  const v = stateOf<AudioOutput>(entity);
  if (!v) return null;
  const disabled = entity.state?.status === "offline" || pending !== null;
  const connections = entity.options.connections ?? [];

  const run = (action: string, args: Record<string, unknown>, patch?: Partial<AudioOutput>) =>
    call(action, { output: entity.id, ...args }, patch ? { entityId: entity.id, patch } : undefined).catch(
      () => undefined,
    );
  // Without a connection, the hub uses the one used last.
  const use = (connection?: string) => {
    setPending(connection ?? "");
    void run("audio.set_output", connection ? { connection } : {}).finally(() => setPending(null));
  };

  const status =
    pending !== null
      ? t("audio.connecting")
      : v.active
        ? t("audio.active")
        : v.connected
          ? t("audio.connected")
          : t("audio.notConnected");
  const via = (c: string) => t(`audio.via.${c}` as MessageKey);
  const subtitle = connections.length > 1 && v.connection && pending === null ? `${status} · ${via(v.connection)}` : status;

  return (
    <CardShell
      entity={entity}
      className={cx("audio", v.active && "on")}
      subtitle={subtitle}
      action={
        <Pressable className={cx("button", !v.active && "primary")} disabled={disabled || v.active} onPress={() => use()}>
          {v.active ? t("audio.inUse") : t("audio.use")}
        </Pressable>
      }
    >
      {connections.length > 1 && (
        <Chips
          label={t("audio.connection")}
          choices={connections.map((c) => ({ id: c, label: via(c) }))}
          selected={pending || v.connection || null}
          disabled={disabled}
          onSelect={(c) => {
            if (c !== v.connection || !v.active) use(c);
          }}
        />
      )}
      {v.connected && v.volume != null && (
        <Slider
          label={t("audio.volume")}
          value={v.volume}
          min={0}
          max={100}
          step={1}
          disabled={disabled}
          format={(n) => `${n}%`}
          onCommit={(level) => void run("audio.set_volume", { level }, { volume: level })}
        />
      )}
      {v.connected && (
        <div className="chips">
          <Pressable
            className="chip"
            active={!!v.muted}
            disabled={disabled}
            onPress={() => void run("audio.set_volume", { muted: !v.muted }, { muted: !v.muted })}
          >
            {t("audio.mute")}
          </Pressable>
          {v.connection === "bluetooth" && !v.active && entity.capabilities.includes("connect") && (
            <Pressable
              className="chip"
              disabled={disabled}
              onPress={() => void run("audio.connect", { connected: false }, { connected: false })}
            >
              {t("audio.disconnect")}
            </Pressable>
          )}
        </div>
      )}
    </CardShell>
  );
}
