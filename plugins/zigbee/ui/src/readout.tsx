import {
  cn,
  Inline,
  Stack,
  Text,
  type IconType,
  type Locale,
} from "@shelter/sdk";
import { DeviceMarks, type Presence } from "./presence";
import { FIELDS, type FieldId, type Severity } from "./fields";
import { useT, type Translate } from "./i18n";
import { StateLine } from "./parts";
import { TONE_SURFACE } from "./surfaces";
import { formatMeasure, isDetected } from "./readings";
import type { SensorState } from "./types.gen";

const SEVERITY_TEXT: Record<Severity, string> = {
  alarm: "text-destructive",
  warning: "text-warning",
  activity: "text-on-untoned",
};

// Small words in `on` fall under 4.5:1 on the light card (an amber that does reads brown):
// activity's words stay in the foreground and its glyph says it in amber.
const SEVERITY_WORD: Record<Severity, string | null> = {
  alarm: "text-destructive",
  warning: "text-warning",
  activity: null,
};

const SEVERITY_TILE: Record<Severity, string> = {
  alarm: TONE_SURFACE.destructive,
  warning: TONE_SURFACE.warning,
  activity: "border-on-untoned/40 bg-on-untoned/10",
};

export interface Shown {
  icon: IconType;
  name: string;
  text: string;
  severity: Severity | null;
}

export function show(
  id: FieldId,
  v: SensorState,
  t: Translate,
  locale: Locale,
): Shown {
  const field = FIELDS[id];
  const name = t(field.name);
  const value = v[id];
  switch (field.kind) {
    case "measure":
      return {
        icon: field.icon,
        name,
        text: formatMeasure(
          field,
          typeof value === "number" ? value : null,
          locale,
        ),
        severity: null,
      };
    case "words": {
      const key = typeof value === "string" ? field.words[value] : undefined;
      return {
        icon: field.icon,
        name,
        text: key ? t(key) : typeof value === "string" ? value : "—",
        severity: null,
      };
    }
    case "detection": {
      const detected = isDetected(field, value);
      return {
        icon: detected ? (field.iconDetected ?? field.icon) : field.icon,
        name,
        text:
          detected === null ? "—" : t(detected ? field.detected : field.clear),
        severity: detected ? field.severity : null,
      };
    }
  }
}

export function Headline({
  shown,
  line,
  presence,
}: {
  shown: Shown;
  line: string | null;
  presence: Presence | null;
}) {
  const { icon: Glyph, name, text, severity } = shown;
  const colour = severity === null ? null : SEVERITY_TEXT[severity];
  const under = line ?? (sameWord(name, text) ? null : name);
  return (
    <Stack gap={1.5} className="min-w-0">
      <Inline gap={2} className="min-w-0">
        {severity !== null && (
          <Glyph
            aria-hidden
            weight="fill"
            className={cn(
              "size-7 shrink-0",
              colour,
              severity === "alarm" && "motion-safe:animate-pulse",
            )}
          />
        )}
        <Text role="hero" truncate className={cn(colour)}>
          {text}
        </Text>
      </Inline>
      <StateLine
        // The row keeps its line's place while it says nothing, so the marks stay at its end.
        line={
          <Text role="meta" truncate>
            {under}
          </Text>
        }
        pending={false}
        marks={presence && <DeviceMarks presence={presence} />}
        marksAtEnd
      />
    </Stack>
  );
}

export function Reading({ shown }: { shown: Shown }) {
  const { icon: Glyph, name, text, severity } = shown;
  const colour = severity === null ? null : SEVERITY_TEXT[severity];
  return (
    <Stack gap={0} className="min-w-0">
      <Inline gap={1} className="min-w-0">
        <Glyph
          aria-hidden
          className={cn("size-3.5 shrink-0 text-muted-foreground", colour)}
        />
        <Text role="meta" truncate>
          {name}
        </Text>
      </Inline>
      <Text
        role="body"
        truncate
        className={cn(
          severity && SEVERITY_WORD[severity],
          severity && "font-medium",
        )}
      >
        {text}
      </Text>
    </Stack>
  );
}

export function Tile({ shown }: { shown: Shown }) {
  const t = useT();
  const { icon: Glyph, name, text, severity } = shown;
  const colour = severity === null ? null : SEVERITY_TEXT[severity];
  const value =
    severity !== null && sameWord(name, text) ? t("sensor.detected") : text;
  return (
    <div
      role="listitem"
      className={cn(
        "flex min-w-0 items-center gap-3 rounded-lg border p-3",
        severity !== null && SEVERITY_TILE[severity],
      )}
    >
      <span
        aria-hidden
        className={cn(
          "flex size-9 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground",
          colour && `bg-transparent ${colour}`,
        )}
      >
        <Glyph className="size-5" weight={severity ? "fill" : "regular"} />
      </span>
      <Stack gap={0} className="min-w-0">
        <Text role="meta" truncate>
          {name}
        </Text>
        <Text
          role="value"
          truncate
          className={cn(severity && SEVERITY_WORD[severity])}
        >
          {value}
        </Text>
      </Stack>
    </div>
  );
}

function sameWord(one: string, other: string): boolean {
  return one.toLowerCase() === other.toLowerCase();
}
