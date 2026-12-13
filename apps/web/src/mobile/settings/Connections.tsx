import {
  PlusIcon,
  SlidersHorizontalIcon,
  TrashIcon,
  UsersIcon,
} from "@phosphor-icons/react";
import { useCallback, useEffect, useRef, useState } from "react";
import type {
  ConnectionAdminOut,
  OpenUrl,
  PluginOut,
  SetupOut,
} from "@shelter/sdk";
import {
  CallFailed,
  ConfirmDialog,
  IconButton,
  List,
  ListRow,
  Section,
} from "@shelter/sdk";
import { Button } from "@shelter/sdk/ui/button";
import { Switch } from "@shelter/sdk/ui/switch";
import {
  adminCall,
  adminQuery,
  hubOperations,
  opensInBrowser,
} from "../../core/admin";
import { useHub } from "../../core/hub";
import type { Translate } from "../../core/i18n";
import { leave } from "../../core/router";
import {
  AddDialog,
  ChangeDialog,
  GuestsDialog,
  type AddArgs,
  type ChangeArgs,
} from "./ConnectionDialogs";
import { Nothing } from "./List";

type Open =
  | { kind: "add" }
  | { kind: "change" | "guests"; connection: ConnectionAdminOut }
  | null;

export function Connections() {
  const t = useHub((s) => s.t);
  const statuses = useHub((s) => s.connections); // a new list when one changes
  const [connections, setConnections] = useState<ConnectionAdminOut[] | null>(
    null,
  );
  const [plugins, setPlugins] = useState<PluginOut[]>([]);
  const [open, setOpen] = useState<Open>(null);
  // The target stays set while the dialog closes, so its title does not empty mid-fade.
  const [removing, setRemoving] = useState<ConnectionAdminOut | null>(null);
  const [asking, setAsking] = useState(false);
  const ask = (target: ConnectionAdminOut) => {
    setRemoving(target);
    setAsking(true);
  };

  const loads = useRef(0);
  const load = useCallback(async () => {
    const seq = ++loads.current;
    try {
      const [listed, installed] = await Promise.all([
        adminQuery("connections.list", {}),
        adminQuery("connections.plugins", {}),
      ]);
      if (seq !== loads.current) return; // a later load has newer data
      setConnections(listed);
      setPlugins(installed);
    } catch (err) {
      useHub.getState().fail(err);
      setConnections((now) => now ?? []);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load, statuses]);

  const run = async (change: Promise<unknown>): Promise<boolean> => {
    try {
      await change;
    } catch {
      return false;
    }
    await load();
    return true;
  };

  /** Adds a connection or changes its settings, then closes the dialog. A refusal rejects,
   * so the dialog's form shows it on its fields, not in a toast. */
  const save = async (change: () => Promise<unknown>) => {
    try {
      await change();
    } catch (err) {
      throw err instanceof CallFailed && err.code === "offline"
        ? new Error(t("error.offline"))
        : err;
    }
    await load();
    setOpen(null);
  };

  const byId = new Map(plugins.map((p) => [p.id, p]));
  const close = () => setOpen(null);
  const taken = connections?.map((c) => c.id) ?? [];

  return (
    <Section
      title={t("settings.connections")}
      actions={
        plugins.length ? (
          <IconButton
            icon={PlusIcon}
            label={t("settings.addConnection")}
            onClick={() => setOpen({ kind: "add" })}
          />
        ) : null
      }
    >
      {connections?.length === 0 ? (
        <Nothing>{t("settings.noConnections")}</Nothing>
      ) : null}
      {connections?.length ? (
        <List label={t("settings.connections")}>
          {connections.map((c) => {
            const plugin = byId.get(c.plugin);
            // The hub refuses a setup action of a connection that does not run. One that
            // runs but is unwell often lacks what a setup action gives (an account).
            const actions = c.enabled && c.status === "running" ? c.setup : [];
            return (
              <ListRow
                key={c.id}
                title={c.name}
                meta={describe(c, plugin, t)}
                actions={
                  <>
                    {plugin ? (
                      <>
                        <IconButton
                          icon={SlidersHorizontalIcon}
                          label={t("settings.change")}
                          onClick={() =>
                            setOpen({ kind: "change", connection: c })
                          }
                        />
                        <IconButton
                          icon={UsersIcon}
                          label={t("settings.guests")}
                          onClick={() =>
                            setOpen({ kind: "guests", connection: c })
                          }
                        />
                      </>
                    ) : null}
                    <IconButton
                      icon={TrashIcon}
                      label={t("settings.remove")}
                      onClick={() => ask(c)}
                    />
                    <Switch
                      checked={c.enabled}
                      aria-label={t("settings.enabled")}
                      onCheckedChange={(on) =>
                        void run(
                          adminCall("connections.set_enabled", {
                            id: c.id,
                            enabled: on,
                          }),
                        )
                      }
                    />
                  </>
                }
              >
                {actions.length ? (
                  <div className="flex flex-wrap gap-2">
                    {actions.map((action) => (
                      <Button
                        key={action.op}
                        size="sm"
                        variant={
                          c.health.level === "ok" ? "outline" : "default"
                        }
                        onClick={() => void runSetup(c.id, action, t)}
                      >
                        {action.description}
                      </Button>
                    ))}
                  </div>
                ) : null}
              </ListRow>
            );
          })}
        </List>
      ) : null}

      {open?.kind === "add" ? (
        <AddDialog
          plugins={plugins}
          taken={taken}
          onClose={close}
          onAdd={(args: AddArgs) =>
            save(() => adminQuery("connections.add", args))
          }
        />
      ) : null}
      {open?.kind === "change" && byId.get(open.connection.plugin) ? (
        <ChangeDialog
          key={open.connection.id}
          connection={open.connection}
          plugin={byId.get(open.connection.plugin)!}
          onClose={close}
          onSave={({ settings, name }: ChangeArgs) =>
            save(async () => {
              const id = open.connection.id;
              // The name first: it applies at once, and the change restarts the connection.
              if (name !== undefined)
                await adminQuery("connections.rename", {
                  id,
                  name: name || null,
                });
              await adminQuery("connections.change", { id, settings });
            })
          }
        />
      ) : null}
      {open?.kind === "guests" ? (
        <GuestsDialog
          key={open.connection.id}
          connection={open.connection}
          onClose={close}
          onSet={(entity, guests) =>
            run(adminCall("connections.set_guests", { entity, guests }))
          }
        />
      ) : null}
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={t("settings.removeTitle", { name: removing?.name ?? "" })}
        description={t("settings.removeText")}
        operations={hubOperations}
        target="connections"
        op="connections.remove"
        args={{ id: removing?.id ?? "" }}
        confirmText={t("settings.remove")}
        destructive
        onDone={() => void load()}
      />
    </Section>
  );
}

/** Runs a setup action on its connection; core holds it to `OpenUrl | None`, and a URL
 * opens in the browser. */
async function runSetup(
  connection: string,
  action: SetupOut,
  t: Translate,
): Promise<void> {
  const hub = useHub.getState();
  let result: OpenUrl | null;
  try {
    result = (await hub.call(connection, action.op, {})) as OpenUrl | null;
  } catch {
    return; // the store told the person
  }
  if (result === null)
    hub.notify(t("settings.setupDone", { action: action.description }));
  else if (opensInBrowser(result)) leave(result.url);
  else hub.notify(t("settings.setupBadUrl", { action: action.description }));
}

function describe(
  c: ConnectionAdminOut,
  plugin: PluginOut | undefined,
  t: Translate,
): string {
  if (!plugin) return t("settings.pluginGone");
  if (!c.enabled) return t("settings.off");
  if (c.status === "running") return c.health.problem ?? t("settings.running");
  if (c.status === "starting") return t("settings.starting");
  return (
    c.health.problem ??
    t(c.status === "error" ? "settings.failed" : "settings.stopped")
  );
}
