// A range as the field's muted line says it: "10–600", "at least 1", "more than 0, at most 1".
import type { SdkT } from "../draft";

interface Bounds {
  min: number | null;
  max: number | null;
  /** Exclusive bounds. */
  above?: number | null;
  below?: number | null;
}

export function rangeText(
  t: SdkT,
  { min, max, above = null, below = null }: Bounds,
): string | null {
  if (min !== null && max !== null) return t("form.between", { min, max });
  const parts = [
    min !== null
      ? t("form.atLeast", { min })
      : above !== null
        ? t("form.moreThan", { min: above })
        : null,
    max !== null
      ? t("form.atMost", { max })
      : below !== null
        ? t("form.lessThan", { max: below })
        : null,
  ].filter((part) => part !== null);
  return parts.length ? parts.join(", ") : null;
}
