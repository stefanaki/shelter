// The owners' Automations page: scenes (run them) and automations (switch them on and off),
// each opening its own view. The shell's header holds the page's title.
import {
  IconButton,
  isLive,
  List,
  ListRow,
  Section,
  Stack,
  Text,
  useAction,
  useEntities,
  useLocale,
  useNow,
  usePageRoute,
  type EntityOut,
} from "@shelter/sdk";
import { PlayIcon, PlusIcon } from "@phosphor-icons/react";
import { isScene, localId, status, stepCount, valueOf } from "./automations";
import { EnableSwitch } from "./Cards";
import { useSummary } from "./describe";
import { useT } from "./i18n";

const SCENES = (e: EntityOut) => e.plugin === "automation" && isScene(e);
const AUTOMATIONS = (e: EntityOut) => e.plugin === "automation" && e.type === "automation" && !isScene(e);

export function AutomationsPage() {
  const t = useT();
  const locale = useLocale();
  const route = usePageRoute();
  const call = useAction();
  const scenes = useEntities(SCENES);
  const automations = useEntities(AUTOMATIONS);
  useNow(60_000);

  return (
    <Stack gap={6}>
      <Section
        title={t("auto.scenes")}
        actions={<IconButton icon={PlusIcon} label={t("auto.newScene")} onClick={() => route.navigate(["new"])} />}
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
                  meta={v && `${stepCount(v.steps ?? 0, t)} · ${status(v, locale, t)}`}
                  actions={
                    <IconButton
                      icon={PlayIcon}
                      label={t("scene.run")}
                      disabled={!v || !!v.running || !isLive(e)}
                      onClick={() => void call("automation.run", { automation: e.id }).catch(() => undefined)}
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
        actions={<IconButton icon={PlusIcon} label={t("auto.newAutomation")} onClick={() => route.navigate(["new", "automation"])} />}
      >
        {automations.length === 0 && <Text role="muted">{t("auto.noAutomations")}</Text>}
        {automations.length > 0 && (
          <List label={t("auto.automations")}>
            {automations.map((e) => (
              <AutomationRow key={e.id} entity={e} href={route.href(["automation", localId(e.id)])} />
            ))}
          </List>
        )}
      </Section>
    </Stack>
  );
}

function AutomationRow({ entity, href }: { entity: EntityOut; href: string }) {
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
