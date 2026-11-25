// Shown by a device that isn't paired yet: a code and a QR code an owner scans to approve.
import { useEffect, useState } from "react";
import type { PairStartOut } from "@shelter/sdk";
import { useHub } from "../core/hub";
import { ApiFailure } from "@shelter/sdk";
import {
  approveUrl,
  checkPairing,
  deviceName,
  forgetPairing,
  startPairing,
  storedRequest,
} from "../core/pairing";
import { Qr } from "@shelter/sdk";
import { Button } from "@shelter/sdk/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@shelter/sdk/ui/card";

type Phase =
  | { name: "starting" }
  | { name: "waiting"; req: PairStartOut }
  | { name: "denied" }
  | { name: "expired" }
  | { name: "error"; message: string };

const POLL_MS = 2000;

export function PairingScreen({
  onPaired,
  note,
}: {
  onPaired(): void;
  note?: string;
}) {
  const t = useHub((s) => s.t);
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
          !cancelled && setPhase({ name: "error", message: String(err) }),
      );
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  // Poll until an owner answers.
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
        if (err instanceof ApiFailure && err.status === 404) {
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
    <main className="flex h-dvh items-center justify-center overflow-y-auto bg-background p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <CardTitle className="text-xl">{t("pair.title")}</CardTitle>
          {note && <CardDescription>{note}</CardDescription>}
        </CardHeader>
        <CardContent className="flex flex-col items-center gap-3 text-center">
          {phase.name === "waiting" && (
            <>
              <Qr
                text={approveUrl(phase.req)}
                className="h-48 w-48 rounded-md"
              />
              <p
                className="font-mono text-3xl font-semibold tabular-nums tracking-widest"
                aria-label="pairing code"
              >
                {phase.req.code.slice(0, 3)} {phase.req.code.slice(3)}
              </p>
              <p className="text-sm">{t("pair.scan")}</p>
              <p className="text-sm text-muted-foreground">
                {t("pair.orEnter")}
              </p>
              <p className="text-xs text-muted-foreground">
                {t("pair.firstOwner", { code: phase.req.code })}
              </p>
              <p className="animate-pulse text-sm text-muted-foreground">
                {t("pair.waiting")}
              </p>
            </>
          )}
          {phase.name === "starting" && (
            <p className="text-sm text-muted-foreground">
              {t("conn.connecting")}
            </p>
          )}
          {(phase.name === "denied" ||
            phase.name === "expired" ||
            phase.name === "error") && (
            <>
              <p className="text-sm">
                {phase.name === "denied"
                  ? t("pair.denied")
                  : phase.name === "expired"
                    ? t("pair.expired")
                    : t("pair.error", { message: phase.message })}
              </p>
              <Button onClick={retry}>{t("pair.retry")}</Button>
            </>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
