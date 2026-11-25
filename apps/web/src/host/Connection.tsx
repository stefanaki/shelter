// The connection's state and the splash. Notices are Sonner toasts (mobile/Toasts.tsx).
import { useHub } from "../core/hub";

/** One line while the hub is not reachable. */
export function ConnectionBanner() {
  const status = useHub((s) => s.status);
  const everOnline = useHub((s) => s.everOnline);
  const t = useHub((s) => s.t);
  if (status === "online" || status === "unpaired") return null;
  return (
    <div
      className="shrink-0 border-b bg-warning/15 px-4 py-1.5 text-center text-sm"
      role="status"
    >
      {everOnline && status === "offline"
        ? t("conn.offline")
        : t("conn.connecting")}
    </div>
  );
}

/** The app's name while it first connects. */
export function Splash() {
  const t = useHub((s) => s.t);
  return (
    <main className="flex h-dvh flex-col items-center justify-center gap-2 bg-background">
      <h1 className="text-2xl font-semibold">{t("app.name")}</h1>
      <p className="animate-pulse text-sm text-muted-foreground">
        {t("conn.connecting")}
      </p>
    </main>
  );
}
