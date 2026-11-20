// Numbers as the cards, charts and tables show them.
import { intlTag, type Locale } from "@shelter/sdk";

export function formatValue(v: number | null | undefined, unit: string | null, locale: Locale): string {
  if (v == null) return "—";
  const digits = Math.abs(v) >= 10 ? 0 : Math.abs(v) >= 1 ? 1 : 2;
  const n = new Intl.NumberFormat(intlTag(locale), { maximumFractionDigits: digits }).format(v);
  return unit ? `${n} ${unit}` : n;
}
