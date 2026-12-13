import {
  List,
  ListRow,
  Section,
  Stack,
  powerTone,
  stateOf,
  Text,
  useEntities,
  useEntity,
  type CardSize,
  type Entity,
  type Tone,
} from "@shelter/sdk";
import { useCallback } from "react";
import { isOffline, usePending, zigbee } from "./calls";
import { useT } from "./i18n";
import {
  LightControls,
  lightPartsFor,
  lightTone,
  type LightChange,
  type LightPatch,
} from "./LightControls";
import { PowerRow, useOnText } from "./parts";
import type { GroupState, LightState } from "./types.gen";

export function GroupCard({
  entity,
  size,
}: {
  entity: Entity;
  size: CardSize;
}) {
  return <Group entity={entity} size={size} />;
}

export function GroupDetail({ entity }: { entity: Entity }) {
  return <Group entity={entity} size={null} />;
}

function Group({ entity, size }: { entity: Entity; size: CardSize | null }) {
  const t = useT();
  const onText = useOnText();
  const { pending, run } = usePending();
  const v = stateOf<GroupState>(entity);
  const can = useMembersCan(v?.members ?? NO_MEMBERS);
  if (!v) return null;
  if (v.kind === null) return <Text role="muted">{t("group.empty")}</Text>;
  const set = (args: LightChange, patch: LightPatch) =>
    run(
      zigbee.call(entity.id, "zigbee.group.set", args, {
        optimistic: { entityId: entity.id, patch },
      }),
    );
  const members = <Members ids={v.members} />;
  if (v.kind === "switch")
    return (
      <Stack gap={3}>
        <PowerRow
          value={onText(v.on)}
          on={v.on}
          pending={pending}
          disabled={isOffline(entity)}
          onChange={(on) => set({ on }, { on })}
        />
        {(size === null || size.h >= 3) && members}
      </Stack>
    );
  return (
    <LightControls
      entity={entity}
      look={{ ...v, ...can }}
      parts={lightPartsFor(size)}
      pending={pending}
      set={set}
      more={size === null && members}
    />
  );
}

const NO_MEMBERS: readonly string[] = [];

function useMembersCan(ids: readonly string[]): {
  dims: boolean;
  colour: boolean;
} {
  const isMember = useCallback((e: Entity) => ids.includes(e.id), [ids]);
  const features = useEntities(isMember).map(
    (e) => stateOf<LightState>(e)?.features,
  );
  return {
    dims: features.some((f) => f?.brightness === true),
    colour: features.some((f) => f?.color === true),
  };
}

function Members({ ids }: { ids: readonly string[] }) {
  const t = useT();
  return (
    <Section title={t("group.members")}>
      <List label={t("group.members")}>
        {ids.map((id) => (
          <Member key={id} id={id} />
        ))}
      </List>
    </Section>
  );
}

function Member({ id }: { id: string }) {
  const t = useT();
  const onText = useOnText();
  const member = useEntity(id);
  if (!member) return <ListRow title={id} meta={t("group.missing")} />;
  const v = stateOf<{ on?: boolean | null }>(member);
  return <ListRow title={member.name} meta={onText(v?.on)} />;
}

export function groupTone(entity: Entity): Tone | null {
  const v = stateOf<GroupState>(entity);
  if (!v?.kind) return null;
  // A group has no meter of its own: its switches read warm at full, as an unmetered one.
  if (v.kind === "switch") return v.on === true ? powerTone() : null;
  return lightTone({ ...v, dims: true, colour: false });
}
