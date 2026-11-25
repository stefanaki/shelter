// Shown while the TV isn't paired: a code and a QR code an owner scans to approve.
import { useEffect, useMemo, useState } from "react";
import type { PairStartOut } from "./api.gen";
import type { Translate } from "./i18n";
import {
  approveUrl,
  checkPairing,
  deviceName,
  forgetPairing,
  PairingFailed,
  startPairing,
  storedRequest,
} from "./pairing";
import { qrImage } from "./qr";

type Phase =
  | { name: "starting" }
  | { name: "waiting"; req: PairStartOut }
  | { name: "denied" }
  | { name: "expired" }
  | { name: "error"; message: string };

const POLL_MS = 2000;

export function PairingScreen({
  t,
  onPaired,
}: {
  t: Translate;
  onPaired(): void;
}) {
  const [phase, setPhase] = useState<Phase>({ name: "starting" });
  const [attempt, setAttempt] = useState(0);

  // Get a code (or reuse the one from before a reload).
  useEffect(() => {
    let cancelled = false;
    const existing = storedRequest();
    if (existing) {
      setPhase({ name: "waiting", req: existing });
      return;
    }
    startPairing(deviceName())
      .then((req) => !cancelled && setPhase({ name: "waiting", req }))
      .catch(
        (err: unknown) =>
          !cancelled && setPhase({ name: "error", message: errorText(err, t) }),
      );
    return () => {
      cancelled = true;
    };
  }, [attempt, t]);

  const req = phase.name === "waiting" ? phase.req : null;
  useEffect(() => {
    if (!req) return;
    let stop = false;
    const poll = async () => {
      try {
        const res = await checkPairing(req);
        if (stop) return;
        if (res.status === "approved") return onPaired();
        if (res.status === "denied") return setPhase({ name: "denied" });
      } catch (err) {
        if (stop) return;
        if (err instanceof PairingFailed && err.status === 404) {
          forgetPairing();
          return setPhase({ name: "expired" });
        }
        // network blip: keep polling
      }
      if (Date.now() / 1000 > req.expires_at) {
        forgetPairing();
        return setPhase({ name: "expired" });
      }
      timer = setTimeout(() => void poll(), POLL_MS);
    };
    let timer = setTimeout(() => void poll(), 300);
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [req, onPaired]);

  const retry = () => {
    forgetPairing();
    setPhase({ name: "starting" });
    setAttempt((n) => n + 1);
  };

  return (
    <main className="pairing">
      <div className="card">
        <h1>{t("pair.title")}</h1>
        {phase.name === "waiting" && <Waiting t={t} req={phase.req} />}
        {phase.name === "starting" && (
          <p className="muted">{t("conn.connecting")}</p>
        )}
        {(phase.name === "denied" ||
          phase.name === "expired" ||
          phase.name === "error") && (
          <>
            <p>
              {phase.name === "denied"
                ? t("pair.denied")
                : phase.name === "expired"
                  ? t("pair.expired")
                  : phase.message}
            </p>
            {/* The one control: OK on the remote presses it. */}
            <button type="button" className="button" autoFocus onClick={retry}>
              {t("pair.retry")}
            </button>
          </>
        )}
      </div>
    </main>
  );
}

function Waiting({ t, req }: { t: Translate; req: PairStartOut }) {
  const qr = useMemo(() => qrImage(approveUrl(req)), [req]);
  return (
    <>
      <img className="qr" src={qr} alt={approveUrl(req)} />
      <p className="code" aria-label="pairing code">
        {req.code.slice(0, 3)} {req.code.slice(3)}
      </p>
      <p>{t("pair.scan")}</p>
      <p className="muted">{t("pair.orEnter")}</p>
      <p className="muted small">{t("pair.firstOwner", { code: req.code })}</p>
      <p className="muted pulse">{t("pair.waiting")}</p>
    </>
  );
}

/** "Can't reach the hub" only when it did not answer; else what the hub said. */
function errorText(err: unknown, t: Translate): string {
  if (err instanceof PairingFailed && err.status !== 0) return err.message;
  return t("pair.error", {
    message: err instanceof Error ? err.message : String(err),
  });
}
