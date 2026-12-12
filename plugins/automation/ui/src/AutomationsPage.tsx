import {
  IconButton,
  isLive,
  List,
  ListRow,
  Page,
  Section,
  Stack,
  Text,
  useEntities,
  useLocale,
  useNow,
  usePageRoute,
  type Entity,
} from "@shelter/sdk";
import { PlayIcon, PlusIcon } from "@phosphor-icons/react";
import { useCallback } from "react";
import { EnableSwitch } from "./AutomationCard";
import {
  automation,
  isAutomation,
  isScene,
  localId,
  status,
  stepCount,
  valueOf,
} from "./automations";
import { AutomationView, NewAutomation, NewScene } from "./AutomationView";
import { useSummary } from "./describe";
import { useT } from "./i18n";

/** The page's own routes: [] the list, ["automation", <local id>] one of them, ["new"] a new
 * scene, ["new", "automation"] a new automation. The list is a content page, an editor a
 * prose one (U25). */
export function AutomationsPage({ connection }: { connection: string }) {
  const { path } = usePageRoute();
  const [kind, local] = path;
  if (kind === "automation" && local)
    return (
      <Page width="prose">
        <AutomationView
          key={local}
          connection={connection}
          id={`${connection}.${local}`}
        />
      </Page>
    );
  if (kind === "new")
    return (
      <Page width="prose">
        {local === "automation" ? (
          <NewAutomation connection={connection} />
        ) : (
          <NewScene connection={connection} />
        )}
      </Page>
    );
  return (
    <Page width="content">
      <AutomationList connection={connection} />
    </Page>
  );
}

function AutomationList({ connection }: { connection: string }) {
  const t = useT();
  const locale = useLocale();
  const route = usePageRoute();
  const scenes = useEntities(
    useCallback(
      (e: Entity) => e.connection === connection && isScene(e),
      [connection],
    ),
  );
  const automations = useEntities(
    useCallback(
      (e: Entity) =>
        e.connection === connection && isAutomation(e) && !isScene(e),
      [connection],
    ),
  );
  useNow(60_000);

  return (
    <Stack gap={6}>
      <Section
        title={t("auto.scenes")}
        actions={
          <IconButton
            icon={PlusIcon}
            label={t("auto.newScene")}
            onClick={() => route.navigate(["new"])}
          />
        }
      >
        {scenes.length === 0 && <Text role="muted">{t("auto.noScenes")}</Text>}
        {scenes.length > 0 && (
          <List label={t("auto.scenes")}>
            {scenes.map((e) => {
              const v = valueOf(e);
              return (
                <ListRow
                  key={e.id}
                  title={e.name}
                  href={route.href(["automation", localId(e.id)])}
                  meta={
                    v &&
                    `${stepCount(v.steps ?? 0, t)} · ${status(v, locale, t)}`
                  }
                  actions={
                    <IconButton
                      icon={PlayIcon}
                      label={t("scene.run")}
                      disabled={!v || !!v.running || !isLive(e)}
                      onClick={() =>
                        void automation
                          .call(e.id, "automation.automation.run", {})
                          .catch(() => undefined)
                      }
                    />
                  }
                />
              );
            })}
          </List>
        )}
      </Section>

      <Section
        title={t("auto.automations")}
        actions={
          <IconButton
            icon={PlusIcon}
            label={t("auto.newAutomation")}
            onClick={() => route.navigate(["new", "automation"])}
          />
        }
      >
        {automations.length === 0 && (
          <Text role="muted">{t("auto.noAutomations")}</Text>
        )}
        {automations.length > 0 && (
          <List label={t("auto.automations")}>
            {automations.map((e) => (
              <AutomationRow
                key={e.id}
                entity={e}
                href={route.href(["automation", localId(e.id)])}
              />
            ))}
          </List>
        )}
      </Section>
    </Stack>
  );
}

function AutomationRow({ entity, href }: { entity: Entity; href: string }) {
  const t = useT();
  const locale = useLocale();
  const v = valueOf(entity);
  const summary = useSummary(entity.id, v?.summary ?? null);
  return (
    <ListRow
      title={entity.name}
      href={href}
      meta={
        v && (
          <>
            {summary && <span>{summary}</span>}
            <span>{status(v, locale, t)}</span>
          </>
        )
      }
      actions={v && <EnableSwitch id={entity.id} on={v.enabled !== false} />}
    />
  );
}
