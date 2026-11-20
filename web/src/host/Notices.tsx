// The TV's notices, the connection's state and the splash. Phones and desktops show notices
// as Sonner toasts (mobile/Toasts.tsx), which stay out of the TV's bundle.
import { useHub } from "../core/hub";

/** The store's notices, for the TV. */
export function Notices() {
  const notices = useHub((s) => s.notices);
  const dismiss = useHub((s) => s.dismiss);
  if (!notices.length) return null;
  return (
    <div className="fixed inset-x-0 bottom-6 z-50 flex flex-col items-center gap-2" role="status">
      {notices.map((n) => (
        <button
          key={n.id}
          type="button"
          className="rounded-lg border bg-popover px-4 py-2 text-sm text-popover-foreground shadow-lg"
          onClick={() => dismiss(n.id)}
        >
          {n.text}
        </button>
      ))}
    </div>
  );
}

/** One line while the hub is not reachable. */
export function ConnectionBanner() {
  const status = useHub((s) => s.status);
  const everOnline = useHub((s) => s.everOnline);
  const t = useHub((s) => s.t);
  if (status === "online" || status === "unpaired") return null;
  return (
    <div className="shrink-0 border-b bg-warning/15 px-4 py-1.5 text-center text-sm" role="status">
      {everOnline && status === "offline" ? t("conn.offline") : t("conn.connecting")}
    </div>
  );
}

/** The app's name while it first connects. */
export function Splash() {
  const t = useHub((s) => s.t);
  return (
    <main className="flex h-screen flex-col items-center justify-center gap-2 bg-background">
      <h1 className="text-2xl font-semibold">{t("app.name")}</h1>
      <p className="animate-pulse text-sm text-muted-foreground">{t("conn.connecting")}</p>
    </main>
  );
}
