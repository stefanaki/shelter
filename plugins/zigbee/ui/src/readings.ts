import { type Locale, formatNumber, intlTag } from "@shelter/sdk";
import {
  type Detection,
  FIELDS,
  type FieldId,
  type Measure,
  type Severity,
  isFieldId,
} from "./fields";
import type { SensorState } from "./types.gen";
import { useCallback, useEffect, useRef, useState } from "react";
import { reasonOf } from "./calls";

const ORDER: FieldId[] = Object.keys(FIELDS).filter(isFieldId);

export function fieldsOf(v: SensorState): FieldId[] {
  return ORDER.filter((id) => v.fields.includes(id));
}

export function isDetected(
  field: Detection,
  value: SensorState[FieldId],
): boolean | null {
  return typeof value === "boolean" ? value === field.when : null;
}

function detectedOf(v: SensorState): FieldId[] {
  const rank: Record<Severity, number> = { alarm: 0, warning: 1, activity: 2 };
  return fieldsOf(v)
    .filter((id) => {
      const field = FIELDS[id];
      return field.kind === "detection" && isDetected(field, v[id]) === true;
    })
    .sort((a, b) => rank[severityOf(a)] - rank[severityOf(b)]);
}

function severityOf(id: FieldId): Severity {
  const field = FIELDS[id];
  return field.kind === "detection" ? field.severity : "activity";
}

export function headlineOf(v: SensorState): FieldId | null {
  const detected = detectedOf(v)[0];
  if (detected !== undefined) return detected;
  const fields = fieldsOf(v);
  return fields.find((id) => FIELDS[id].main) ?? fields[0] ?? null;
}

export function othersOf(v: SensorState, headline: FieldId | null): FieldId[] {
  const detected = detectedOf(v).filter((id) => id !== headline);
  const others = fieldsOf(v).filter(
    (id) => id !== headline && !detected.includes(id),
  );
  return [
    ...detected,
    ...others.filter((id) => FIELDS[id].main),
    ...others.filter((id) => !FIELDS[id].main),
  ];
}

export function severityOn(v: SensorState): Severity | null {
  const first = detectedOf(v)[0];
  return first === undefined ? null : severityOf(first);
}

export function formatMeasure(
  field: Measure,
  value: number | null | undefined,
  locale: Locale,
): string {
  if (value == null) return "—";
  if (field.digits === null) return formatNumber(value, locale, field.unit);
  const number = new Intl.NumberFormat(intlTag(locale), {
    maximumFractionDigits: field.digits,
  }).format(value);
  if (field.unit === null) return number;
  // A percent sits on its number, as the light's and the cover's do.
  return field.unit === "%" ? `${number}%` : `${number} ${field.unit}`;
}

export interface Read<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  askedAt: number | null;
  reload(): void;
}

interface Answer<T> {
  data: T | null;
  error: string | null;
  askedAt: number | null;
}

export function useRead<T>(
  read: () => Promise<T>,
  every: (data: T | null) => number | null,
  revision = "",
): Read<T> {
  const [answer, setAnswer] = useState<Answer<T>>({
    data: null,
    error: null,
    askedAt: null,
  });
  const [loading, setLoading] = useState(true);
  // Each read's number; an answer to any but the newest is dropped.
  const newest = useRef(0);

  const reload = useCallback(() => {
    if (document.visibilityState === "hidden") return;
    newest.current += 1;
    const mine = newest.current;
    const askedAt = Date.now();
    read().then(
      (data) => {
        if (mine !== newest.current) return;
        setAnswer({ data, error: null, askedAt });
        setLoading(false);
      },
      (err: unknown) => {
        if (mine !== newest.current) return;
        setAnswer((last) => ({ ...last, error: reasonOf(err) }));
        setLoading(false);
      },
    );
  }, [read]);

  useEffect(() => reload(), [reload, revision]);
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") reload();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      newest.current += 1;
    };
  }, [reload]);

  const everyMs = every(answer.data);
  useEffect(() => {
    if (everyMs === null) return;
    const timer = setInterval(reload, everyMs);
    return () => clearInterval(timer);
  }, [everyMs, reload]);

  return { ...answer, loading, reload };
}
