import { useHub } from "../core/hub";

/** Short messages, e.g. an action that failed and was rolled back. */
export function Notices() {
  const notices = useHub((s) => s.notices);
  const dismiss = useHub((s) => s.dismiss);
  if (!notices.length) return null;
  return (
    <div className="notices" role="status">
      {notices.map((n) => (
        <button key={n.id} type="button" className="notice" onClick={() => dismiss(n.id)}>
          {n.text}
        </button>
      ))}
    </div>
  );
}

export function ConnectionBanner() {
  const status = useHub((s) => s.status);
  const everOnline = useHub((s) => s.everOnline);
  const t = useHub((s) => s.t);
  if (status === "online" || status === "unpaired") return null;
  return (
    <div className="conn-banner" role="status">
      {everOnline && status === "offline" ? t("conn.offline") : t("conn.connecting")}
    </div>
  );
}
