import { useMemo } from "react";
import { qrImage } from "./qrImage";

export function Qr({ text, className }: { text: string; className?: string }) {
  const src = useMemo(() => qrImage(text), [text]);
  return <img className={className} src={src} alt={text} />;
}
