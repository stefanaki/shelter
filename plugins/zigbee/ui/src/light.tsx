import {
  Button,
  type CardSize,
  type Entity,
  Inline,
  Stack,
  type Tone,
  stateOf,
} from "@shelter/sdk";
import { useId } from "react";
import { isOffline, usePending, zigbee } from "./calls";
import { ChoiceRow, RowLabel, useChoiceName } from "./parts";
import { useT } from "./i18n";
import {
  LightControls,
  type LightLook,
  lightPartsFor,
  lightTone,
} from "./LightControls";
import {
  DeviceFacts,
  DeviceLine,
  DeviceMarks,
  FACTS_FROM_H,
  usePresence,
} from "./presence";
import type { LightState, ZigbeeLightSetArgs } from "./types.gen";

export function LightCard({
  entity,
  size,
}: {
  entity: Entity;
  size: CardSize;
}) {
  return <Light entity={entity} size={size} />;
}

export function LightDetail({ entity }: { entity: Entity }) {
  return <Light entity={entity} size={null} />;
}

function Light({ entity, size }: { entity: Entity; size: CardSize | null }) {
  const presence = usePresence(entity);
  const { pending, run } = usePending();
  const v = stateOf<LightState>(entity);
  if (!v) return null;
  const send = (args: ZigbeeLightSetArgs, patch: Partial<LightState>) =>
    run(
      zigbee.call(entity.id, "zigbee.light.set", args, {
        optimistic: { entityId: entity.id, patch },
      }),
    );
  const foot = size !== null && size.h >= FACTS_FROM_H;
  const controls = (
    <LightControls
      entity={entity}
      look={lookOf(v)}
      parts={lightPartsFor(size)}
      pending={pending}
      away={presence.away}
      marks={size === null || foot ? null : <DeviceMarks presence={presence} />}
      set={send}
      more={
        <Settings entity={entity} v={v} send={send} detail={size === null} />
      }
    />
  );
  if (size === null)
    return (
      <Stack gap={6}>
        {controls}
        <DeviceFacts presence={presence} />
      </Stack>
    );
  return (
    <Stack gap={3} grow>
      {controls}
      {foot && <DeviceLine presence={presence} />}
    </Stack>
  );
}

function Settings({
  entity,
  v,
  send,
  detail,
}: {
  entity: Entity;
  v: LightState;
  detail: boolean;
  send(args: ZigbeeLightSetArgs, patch: Partial<LightState>): void;
}) {
  const t = useT();
  const effectName = useChoiceName("effect");
  const effectsId = useId();
  const disabled = isOffline(entity);
  const effects = v.effects ?? [];
  const behaviours = detail ? (v.power_on_behaviors ?? []) : [];
  if (effects.length === 0 && behaviours.length === 0) return null;
  return (
    <Stack gap={3}>
      {effects.length > 0 && (
        <Stack gap={1.5}>
          <RowLabel id={effectsId}>{t("light.effect")}</RowLabel>
          {/* An effect is something the light does once: a button, not a mode. */}
          <div role="group" aria-labelledby={effectsId}>
            <Inline gap={1} wrap>
              {effects.map((effect) => (
                <Button
                  key={effect}
                  variant="outline"
                  size="sm"
                  disabled={disabled}
                  onClick={() => send({ effect }, {})}
                >
                  {effectName(effect)}
                </Button>
              ))}
            </Inline>
          </div>
        </Stack>
      )}
      {behaviours.length > 0 && (
        <ChoiceRow
          label={t("light.powerOn")}
          prefix="powerOn"
          values={behaviours}
          selected={v.power_on_behavior ?? null}
          disabled={disabled}
          onSelect={(power_on_behavior) =>
            send({ power_on_behavior }, { power_on_behavior })
          }
        />
      )}
    </Stack>
  );
}

function lookOf(v: LightState): LightLook {
  return { ...v, dims: v.features.brightness, colour: v.features.color };
}

export function zigbeeLightTone(entity: Entity): Tone | null {
  const v = stateOf<LightState>(entity);
  return v ? lightTone(lookOf(v)) : null;
}
