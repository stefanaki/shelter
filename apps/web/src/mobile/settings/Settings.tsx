import {
  DevicesIcon,
  GraphIcon,
  PlugIcon,
  QrCodeIcon,
  RobotIcon,
  TranslateIcon,
} from "@phosphor-icons/react";
import { Badge } from "@shelter/sdk/ui/badge";
import { Label } from "@shelter/sdk/ui/label";
import { RadioGroup, RadioGroupItem } from "@shelter/sdk/ui/radio-group";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@shelter/sdk/ui/tabs";
import {
  IconButton,
  isLocale,
  LOCALES,
  Section,
  type IconType,
  type Locale,
} from "@shelter/sdk";
import { agentConnection } from "../../core/agent";
import { useHub } from "../../core/hub";
import { navigate, SETTINGS_TABS, type SettingsTab } from "../../core/router";
import { Agent } from "./Agent";
import { Connections } from "./Connections";
import { Devices } from "./Devices";
import { Pairing } from "./Pairing";

const ICONS: Record<SettingsTab, IconType> = {
  connections: PlugIcon,
  devices: DevicesIcon,
  pairing: QrCodeIcon,
  agent: RobotIcon,
  language: TranslateIcon,
};

function isTab(value: string): value is SettingsTab {
  return (SETTINGS_TABS as readonly string[]).includes(value);
}

const LANGUAGE_NAMES: Record<Locale, string> = {
  en: "English",
  el: "Ελληνικά",
};

export function Settings({ tab = "connections" }: { tab?: SettingsTab }) {
  const t = useHub((s) => s.t);
  const waiting = useHub((s) => s.pending?.length ?? 0);
  const hasAgent = useHub((s) => agentConnection(s.connections) !== null);
  const tabs = hasAgent
    ? SETTINGS_TABS
    : SETTINGS_TABS.filter((id) => id !== "agent");
  const activeTab: SettingsTab =
    tab === "agent" && !hasAgent ? "connections" : tab;
  return (
    <Tabs
      value={activeTab}
      onValueChange={(v) => {
        if (isTab(v)) navigate({ name: "settings", tab: v });
      }}
      className="flex min-w-0 flex-col gap-4"
    >
      {/* The tabs fit a phone only as icons over short labels. */}
      <TabsList
        className={`grid w-full ${hasAgent ? "grid-cols-5" : "grid-cols-4"} group-data-[orientation=horizontal]/tabs:h-auto md:flex md:w-fit`}
      >
        {tabs.map((id) => {
          const Icon = ICONS[id];
          const waits = id === "pairing" && waiting > 0;
          return (
            <TabsTrigger
              key={id}
              value={id}
              className="min-w-0 flex-col gap-1 px-1 text-xs md:flex-none md:flex-row md:gap-2 md:px-3 md:text-sm"
            >
              <span className="relative">
                <Icon aria-hidden className="h-4 w-4 shrink-0" />
                {waits ? (
                  <span
                    aria-hidden
                    className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-primary md:hidden"
                  />
                ) : null}
              </span>
              <span className="max-w-full truncate">
                {t(`settings.tab.${id}`)}
              </span>
              {waits ? (
                <span className="sr-only">
                  {t("settings.waiting", { count: waiting })}
                </span>
              ) : null}
              {waits ? (
                <Badge aria-hidden className="hidden px-1.5 md:inline-flex">
                  {waiting}
                </Badge>
              ) : null}
            </TabsTrigger>
          );
        })}
      </TabsList>
      <TabsContent value="connections" className="mt-0">
        <Connections />
      </TabsContent>
      <TabsContent value="devices" className="mt-0">
        <Devices />
      </TabsContent>
      <TabsContent value="pairing" className="mt-0">
        <Pairing />
      </TabsContent>
      {hasAgent && (
        <TabsContent value="agent" className="mt-0">
          <Agent />
        </TabsContent>
      )}
      <TabsContent value="language" className="mt-0">
        <Language />
      </TabsContent>
    </Tabs>
  );
}

export function SettingsActions() {
  const t = useHub((s) => s.t);
  return (
    <IconButton
      icon={GraphIcon}
      label={t("nav.system")}
      onClick={() => navigate({ name: "system" })}
    />
  );
}

function Language() {
  const t = useHub((s) => s.t);
  const locale = useHub((s) => s.locale);
  return (
    <Section title={t("settings.language")}>
      <RadioGroup
        aria-label={t("settings.language")}
        value={locale}
        onValueChange={(l) => {
          if (isLocale(l)) useHub.getState().setLocale(l, true);
        }}
      >
        {LOCALES.map((l) => (
          <div key={l} className="flex items-center gap-2">
            <RadioGroupItem value={l} id={`locale-${l}`} />
            <Label htmlFor={`locale-${l}`}>{LANGUAGE_NAMES[l]}</Label>
          </div>
        ))}
      </RadioGroup>
    </Section>
  );
}
