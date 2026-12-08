import {
  ArrowLineDownIcon,
  ArrowLineUpIcon,
  StopIcon,
} from "@phosphor-icons/react";
import {
  IconButton,
  Inline,
  RangeSlider,
  Stack,
  stateOf,
  type CardSize,
  type Entity,
} from "@shelter/sdk";
import type { ReactNode } from "react";
import { isOffline, usePending, zigbee } from "./calls";
import { useT } from "./i18n";
import { StateText } from "./parts";
import {
  DeviceFacts,
  DeviceLine,
  DeviceMarks,
  FACTS_FROM_H,
  usePresence,
} from "./presence";
import type { CoverMotion, CoverState } from "./types.gen";

type Move = "open" | "stop" | "close";
const OP = {
  open: "zigbee.cover.open",
  stop: "zigbee.cover.stop",
  close: "zigbee.cover.close",
} as const;
const AFTER: Record<Move, CoverMotion> = {
  open: "open",
  stop: "stopped",
  close: "closed",
};
// Below this width the buttons go under the state.
const BUTTONS_BESIDE_FROM_W = 4;

function coverPartsFor(size: CardSize | null): {
  position: boolean;
  tilt: boolean;
} {
  if (size === null) return { position: true, tilt: true };
  return {
    position: size.w >= BUTTONS_BESIDE_FROM_W,
    tilt: size.w >= BUTTONS_BESIDE_FROM_W && size.h >= 3,
  };
}

export function CoverCard({
  entity,
  size,
}: {
  entity: Entity;
  size: CardSize;
}) {
  return <Cover entity={entity} size={size} />;
}

export function CoverDetail({ entity }: { entity: Entity }) {
  return <Cover entity={entity} size={null} />;
}

function Cover({ entity, size }: { entity: Entity; size: CardSize | null }) {
  const t = useT();
  const presence = usePresence(entity);
  const { pending, run } = usePending();
  const v = stateOf<CoverState>(entity);
  if (!v) return null;
  const disabled = isOffline(entity);
  const parts = coverPartsFor(size);
  const foot = size !== null && size.h >= FACTS_FROM_H;
  const move = (how: Move) =>
    run(
      zigbee.call(
        entity.id,
        OP[how],
        {},
        { optimistic: { entityId: entity.id, patch: { state: AFTER[how] } } },
      ),
    );
  const set = (patch: { position?: number; tilt?: number }) =>
    run(
      zigbee.call(entity.id, "zigbee.cover.set", patch, {
        optimistic: { entityId: entity.id, patch },
      }),
    );
  const buttons = (
    <Inline gap={1}>
      <IconButton
        icon={ArrowLineUpIcon}
        label={t("cover.open")}
        variant="outline"
        disabled={disabled}
        onClick={() => move("open")}
      />
      <IconButton
        icon={StopIcon}
        label={t("cover.stop")}
        variant="outline"
        disabled={disabled}
        onClick={() => move("stop")}
      />
      <IconButton
        icon={ArrowLineDownIcon}
        label={t("cover.close")}
        variant="outline"
        disabled={disabled}
        onClick={() => move("close")}
      />
    </Inline>
  );
  const beside = size === null || size.w >= BUTTONS_BESIDE_FROM_W;
  const controls = (
    <Stack gap={3}>
      <Inline justify="between" gap={3}>
        <CoverStatus
          v={v}
          pending={pending}
          away={presence.away}
          marks={
            size === null || foot ? null : <DeviceMarks presence={presence} />
          }
        />
        {beside && buttons}
      </Inline>
      {!beside && buttons}
      {parts.position && v.features.position && (
        <RangeSlider
          entity={entity}
          label={t("cover.position")}
          value={v.position ?? null}
          format={(p) => `${p}%`}
          disabled={disabled}
          onCommit={(position) => set({ position })}
        />
      )}
      {parts.tilt && v.features.tilt && (
        <RangeSlider
          entity={entity}
          label={t("cover.tilt")}
          value={v.tilt ?? null}
          format={(p) => `${p}%`}
          disabled={disabled}
          onCommit={(tilt) => set({ tilt })}
        />
      )}
    </Stack>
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

function CoverStatus({
  v,
  pending,
  away,
  marks,
}: {
  v: CoverState;
  pending: boolean;
  away: string | null;
  marks: ReactNode;
}) {
  const t = useT();
  const said = motionText(t, v.state);
  const known = v.position != null;
  return (
    <StateText
      value={known ? `${v.position}%` : said}
      meta={away ?? (known ? said : undefined)}
      hero={known}
      pending={pending}
      marks={marks}
    />
  );
}

function motionText(
  t: ReturnType<typeof useT>,
  motion: CoverMotion | null | undefined,
): string {
  switch (motion) {
    case "open":
      return t("climate.open");
    case "closed":
      return t("climate.closed");
    case "stopped":
      return t("cover.stopped");
    default:
      return t("state.unknown");
  }
}
