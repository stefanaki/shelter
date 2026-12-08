import { WarningIcon } from "@phosphor-icons/react";
import {
  ErrorState,
  Stack,
  Tabs,
  TabsList,
  TabsTrigger,
  usePageRoute,
} from "@shelter/sdk";
import { BINDINGS } from "./bindings";
import { BindingsTab } from "./BindingsTab";
import { GroupsTab } from "./GroupsTab";
import { useT } from "./i18n";
import { RestartCard, useZigbee2mqtt } from "./RestartCard";
import { Notice } from "./surfaces";

const GROUPS = "groups";

export function GroupsAndBindingsPage({ connection }: { connection: string }) {
  const t = useT();
  const route = usePageRoute();
  const status = useZigbee2mqtt(connection);
  const offline = status.data?.online === false;
  const tab = route.path[0] === BINDINGS ? BINDINGS : GROUPS;
  const tabs = (
    <Tabs
      value={tab}
      onValueChange={(to) => route.replace(to === BINDINGS ? [BINDINGS] : [])}
    >
      <TabsList aria-label={t("page.tabs")} className="w-full md:w-auto">
        <TabsTrigger value={GROUPS}>{t("bind.groups")}</TabsTrigger>
        <TabsTrigger value={BINDINGS}>{t("device.bindings")}</TabsTrigger>
      </TabsList>
    </Tabs>
  );
  return (
    <Stack gap={4}>
      <RestartCard connection={connection} status={status} />
      {offline && (
        <Notice
          tone="warning"
          icon={WarningIcon}
          role="status"
          title={t("devices.offline")}
        >
          {[status.data?.problem, t("groups.offlineHint")]
            .filter((line) => line != null)
            .join(" ")}
        </Notice>
      )}
      {status.error !== null && status.data === null && (
        <ErrorState
          title={t("devices.statusFailed")}
          message={status.error}
          onRetry={status.reload}
        />
      )}
      {tab === BINDINGS ? (
        <BindingsTab connection={connection} status={status} tabs={tabs} />
      ) : (
        <GroupsTab connection={connection} status={status} tabs={tabs} />
      )}
    </Stack>
  );
}
