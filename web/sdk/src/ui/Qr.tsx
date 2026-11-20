// A QR code as SVG (one path), so it stays sharp at any size.
import qrcode from "qrcode-generator";
import { useMemo } from "react";

export function qrPath(text: string): { size: number; d: string } {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let d = "";
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
  }
  return { size: n, d };
}

export function Qr({ text, className }: { text: string; className?: string }) {
  const { size, d } = useMemo(() => qrPath(text), [text]);
  const m = 2; // quiet zone, in modules
  return (
    <svg
      className={className}
      viewBox={`${-m} ${-m} ${size + 2 * m} ${size + 2 * m}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label={text}
    >
      <rect x={-m} y={-m} width={size + 2 * m} height={size + 2 * m} fill="#fff" />
      <path d={d} fill="#000" />
    </svg>
  );
}
