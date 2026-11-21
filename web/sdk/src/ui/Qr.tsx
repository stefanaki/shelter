// A QR code drawn as an image of generated SVG (docs/ui.md U10: no SVG in TSX).
import { useMemo } from "react";
import { qrImage } from "./qrImage";

export function Qr({ text, className }: { text: string; className?: string }) {
  const src = useMemo(() => qrImage(text), [text]);
  return <img className={className} src={src} alt={text} />;
}
