// Push notifications on this device, through a notify connection: a switch and a test.
import { List, ListRow, Section } from "@shelter/sdk";
import { Button } from "@shelter/sdk/ui/button";
import { Switch } from "@shelter/sdk/ui/switch";
import { useEffect, useState } from "react";
import { useHub } from "../../core/hub";
import {
  disablePush,
  enablePush,
  pushEnabled,
  pushSupport,
  testPush,
} from "../../core/push";
import { Nothing } from "./List";

export function Notifications({ connection }: { connection: string }) {
  const t = useHub((s) => s.t);
  const notify = useHub((s) => s.notify);
  const fail = useHub((s) => s.fail);
  const support = pushSupport();
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (support === "ok")
      pushEnabled(connection).then(setOn, () => setOn(false));
  }, [support, connection]);

  const toggle = async () => {
    setBusy(true);
    try {
      if (on) {
        await disablePush(connection);
        setOn(false);
      } else if ((await enablePush(connection)) === "denied") {
        notify(t("push.denied"));
      } else {
        setOn(true);
      }
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };
  const test = async () => {
    try {
      await testPush(connection, t("push.testText"));
      notify(t("push.sent"));
    } catch (err) {
      fail(err);
    }
  };

  return (
    <Section title={t("push.title")}>
      {support !== "ok" ? (
        <Nothing>
          {t(support === "insecure" ? "push.insecure" : "push.unsupported")}
        </Nothing>
      ) : (
        <List>
          <ListRow
            title={t("push.here")}
            meta={t("push.hint")}
            actions={
              <>
                {on ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void test()}
                  >
                    {t("push.test")}
                  </Button>
                ) : null}
                <Switch
                  checked={!!on}
                  disabled={busy || on === null}
                  aria-label={t("push.here")}
                  onCheckedChange={() => void toggle()}
                />
              </>
            }
          />
        </List>
      )}
    </Section>
  );
}
