import {
  Choices,
  Section,
  Stack,
  TimeSeriesChart,
  useNow,
  type Entity,
} from "@shelter/sdk";
import { useState } from "react";
import { zigbee } from "./calls";
import { useT, type MessageKey } from "./i18n";

type HistoryOp =
  "zigbee.switch.history" | "zigbee.sensor.history" | "zigbee.climate.history";

const READING_EVERY_MS = 5 * 60 * 1000;
const HOUR_S = 3600;
const DAY_S = 24 * HOUR_S;

const RANGES = {
  "1h": { seconds: HOUR_S, label: "history.range1h" },
  "6h": { seconds: 6 * HOUR_S, label: "history.range6h" },
  "24h": { seconds: DAY_S, label: "history.range24h" },
  "7d": { seconds: 7 * DAY_S, label: "history.range7d" },
  "30d": { seconds: 30 * DAY_S, label: "history.range30d" },
} as const satisfies Record<string, { seconds: number; label: MessageKey }>;
type RangeId = keyof typeof RANGES;
const DEFAULT_RANGE: RangeId = "24h";

function isRangeId(id: string): id is RangeId {
  return id in RANGES;
}

export function History({
  entity,
  op,
  fields,
  fieldName,
}: {
  entity: Entity;
  op: HistoryOp;
  fields: readonly string[];
  fieldName(field: string): string;
}) {
  const t = useT();
  const [chosen, setChosen] = useState<string | null>(null);
  const [range, setRange] = useState<RangeId>(DEFAULT_RANGE);
  const now = useNow(READING_EVERY_MS);
  const field = chosen !== null && fields.includes(chosen) ? chosen : fields[0];
  // On the readings' boundary, so the arguments stay the same between them.
  const until = Math.floor(now.getTime() / READING_EVERY_MS) * READING_EVERY_MS;
  const since = until / 1000 - RANGES[range].seconds;
  const query = zigbee.useQuery(field === undefined ? null : entity.id, op, {
    field: field ?? "",
    since,
  });
  if (field === undefined) return null;
  return (
    <Section title={t("history.title")}>
      <Stack gap={2}>
        {fields.length > 1 && (
          <Choices
            label={t("history.field")}
            choices={fields.map((id) => ({ id, label: fieldName(id) }))}
            selected={field}
            onSelect={setChosen}
          />
        )}
        <Choices
          label={t("history.range")}
          choices={Object.entries(RANGES).map(([id, { label }]) => ({
            id,
            label: t(label),
          }))}
          selected={range}
          onSelect={(id) => {
            if (isRangeId(id)) setRange(id);
          }}
        />
        <TimeSeriesChart title={fieldName(field)} query={query} />
      </Stack>
    </Section>
  );
}
