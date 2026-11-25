// The store's notices as Sonner toasts, on phones and desktops (docs/ui.md §8.1).
import { Toaster } from "@shelter/sdk/ui/sonner";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { useHub } from "../core/hub";

export function Toasts() {
  const notices = useHub((s) => s.notices);
  const shown = useRef(new Set<number>());
  useEffect(() => {
    for (const n of notices) {
      if (shown.current.has(n.id)) continue;
      shown.current.add(n.id);
      toast(n.text, {
        id: n.id,
        onDismiss: () => useHub.getState().dismiss(n.id),
      });
    }
  }, [notices]);
  return <Toaster position="bottom-center" />;
}
