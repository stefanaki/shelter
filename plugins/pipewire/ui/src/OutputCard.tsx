// An audio output (speakers, a headset): use it, mute it and set its volume; taller, pick its
// connection. The detail adds every output, to move the sound to another.
import {
  Button,
  Choices,
  Inline,
  IconButton,
  operations,
  RangeSlider,
  Section,
  Stack,
  stateOf,
  Text,
  useEntities,
  type CardSize,
  type Entity,
} from "@shelter/sdk";
import { isInUse } from "@shelter/media";
import { SpeakerHighIcon, SpeakerXIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useT, type MessageKey } from "./i18n";
import type { AudioOutputState, PipewireOperations } from "./types.gen";

const pipewire = operations<PipewireOperations>();

const AUDIO_OUTPUT = "media.audio_output";

/** From this height a card has room for the connection choice. */
const TALL = 3;

export function OutputCard({
  entity,
  size,
}: {
  entity: Entity;
  size: CardSize;
}) {
  return <OutputControls entity={entity} full={size.h >= TALL} />;
}

export function OutputDetail({ entity }: { entity: Entity }) {
  const t = useT();
  return (
    <Stack gap={6}>
      <OutputControls entity={entity} full />
      <Section title={t("audio.outputs")}>
        <Outputs />
      </Section>
    </Stack>
  );
}

function OutputControls({ entity, full }: { entity: Entity; full: boolean }) {
  const t = useT();
  // The connection being switched to while the hub works: Bluetooth takes seconds.
  const [pending, setPending] = useState<string | null>(null);
  const v = stateOf<AudioOutputState>(entity);
  if (!v) return null;
  const disabled = entity.state?.status === "offline" || pending !== null;
  const connections = v.connections ?? [];
  const via = (c: string) => t(`audio.via.${c}` as MessageKey);

  const optimistic = (patch: Partial<AudioOutputState>) => ({
    optimistic: { entityId: entity.id, patch },
  });
  const setVolume = (
    args: { level?: number; muted?: boolean },
    patch: Partial<AudioOutputState>,
  ) =>
    void pipewire
      .call(entity.id, "media.audio_output.set_volume", args, optimistic(patch))
      .catch(() => undefined);
  const disconnect = () =>
    void pipewire
      .call(
        entity.id,
        "media.audio_output.connect",
        { connected: false },
        optimistic({ connected: false }),
      )
      .catch(() => undefined);
  // Without a connection, the hub uses the one used last.
  const use = (connection?: string) => {
    setPending(connection ?? "");
    void pipewire
      .call(
        entity.id,
        "media.audio_output.set_output",
        connection ? { connection } : {},
      )
      .catch(() => undefined)
      .finally(() => setPending(null));
  };

  const status =
    pending !== null
      ? t("audio.connecting")
      : v.active
        ? t("audio.active")
        : v.connected
          ? t("audio.connected")
          : t("audio.notConnected");

  return (
    <Stack gap={3}>
      <Inline justify="between" gap={2}>
        <Stack gap={0}>
          <Text role="value" truncate>
            {status}
          </Text>
          {connections.length > 1 && v.connection && pending === null && (
            <Text role="meta" truncate>
              {via(v.connection)}
            </Text>
          )}
        </Stack>
        <Inline gap={1}>
          {v.connected && v.muted != null && (
            <IconButton
              icon={v.muted ? SpeakerXIcon : SpeakerHighIcon}
              label={t("audio.mute")}
              pressed={v.muted}
              disabled={disabled}
              onClick={() =>
                setVolume({ muted: !v.muted }, { muted: !v.muted })
              }
            />
          )}
          {!v.active && (
            <Button size="sm" disabled={disabled} onClick={() => use()}>
              {t("audio.use")}
            </Button>
          )}
        </Inline>
      </Inline>
      {v.connected && v.volume != null && (
        <RangeSlider
          entity={entity}
          range="volume"
          label={t("audio.volume")}
          value={v.volume}
          format={(n) => `${n}%`}
          disabled={disabled}
          onCommit={(level) => setVolume({ level }, { volume: level })}
        />
      )}
      {full && connections.length > 1 && (
        <Stack gap={1.5}>
          <Text role="body">{t("audio.connection")}</Text>
          <Choices
            label={t("audio.connection")}
            choices={connections.map((c) => ({ id: c, label: via(c) }))}
            selected={pending || v.connection || null}
            disabled={disabled}
            onSelect={(c) => {
              if (c !== v.connection || !v.active) use(c);
            }}
          />
        </Stack>
      )}
      {full &&
        v.connection === "bluetooth" &&
        v.connected &&
        !v.active &&
        v.features?.bluetooth && (
          <Inline>
            <Button
              variant="outline"
              size="sm"
              disabled={disabled}
              onClick={disconnect}
            >
              {t("audio.disconnect")}
            </Button>
          </Inline>
        )}
    </Stack>
  );
}

/** Every output: the one in use is selected; picking another moves the sound there. */
function Outputs() {
  const t = useT();
  const outputs = useEntities({ type: AUDIO_OUTPUT });
  const inUse = outputs.find(isInUse)?.id ?? null;
  return (
    <Choices
      label={t("audio.outputs")}
      choices={outputs.map((o) => ({ id: o.id, label: o.name }))}
      selected={inUse}
      onSelect={(id) => {
        if (id !== inUse)
          void pipewire
            .call(id, "media.audio_output.set_output", {})
            .catch(() => undefined);
      }}
    />
  );
}
