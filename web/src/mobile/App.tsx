// The shell on phones and desktops: pairing, the splash, then the frame around the view the
// route names.
import { Page, PageRouteContext, SurfaceContext } from "@shelter/sdk";
import { useMemo, type ReactNode } from "react";
import { reconnect, useHub } from "../core/hub";
import { href, navigate, useRoute, type Route } from "../core/router";
import { text } from "../core/view";
import { CatalogPanel, CatalogSheet } from "../dashboard/Catalog";
import { CatalogDnd } from "../dashboard/drag";
import { Dashboard, DashboardActions } from "../dashboard/Dashboard";
import { useDashboard } from "../dashboard/store";
import { DetailDialog } from "../host/Detail";
import { Splash } from "../host/Notices";
import { PairingScreen } from "../host/PairingScreen";
import { PageSlot } from "../host/Slot";
import { Approve } from "./Approve";
import { Chat } from "./Chat";
import { ConversationPage } from "./Conversation";
import { Frame } from "./Frame";
import { MiniPlayer } from "./MiniPlayer";
import { CommandPalette, PaletteButton } from "./Palette";
import { useNav } from "./nav";
import { Settings } from "./Settings";
import { Toasts } from "./Toasts";

export function MobileApp() {
  const status = useHub((s) => s.status);
  const everOnline = useHub((s) => s.everOnline);
  const t = useHub((s) => s.t);
  const route = useRoute();

  if (status === "unpaired") {
    // Someone scanned another device's QR with a phone that isn't paired: say why they
    // see a pairing screen instead of the approve page.
    const note = route.name === "approve" ? t("pair.approveNeedsOwner") : undefined;
    return <PairingScreen surface="mobile" onPaired={reconnect} note={note} />;
  }
  if (!everOnline) return <Splash />;
  return (
    <SurfaceContext.Provider value="mobile">
      <Shell route={route} />
      <Toasts />
    </SurfaceContext.Provider>
  );
}

export function Shell({ route }: { route: Route }) {
  const nav = useNav(route);
  const title = useTitle(route);
  const home = route.name === "home";
  const editing = useDashboard((s) => s.editing && home);
  return (
    <CatalogDnd>
      <Frame
        nav={nav}
        title={title}
        actions={
          <>
            {home && <DashboardActions />}
            <PaletteButton />
          </>
        }
        aside={editing ? <CatalogPanel /> : undefined}
        footer={route.name === "chat" ? undefined : <MiniPlayer />}
      >
        <View route={route} />
        {home && <CatalogSheet />}
        <CommandPalette nav={nav} />
        <DetailDialog />
      </Frame>
    </CatalogDnd>
  );
}

function useTitle(route: Route): string {
  const t = useHub((s) => s.t);
  const locale = useHub((s) => s.locale);
  const page = useHub((s) => (route.name === "page" ? s.pages.find((p) => p.id === route.id) : undefined));
  switch (route.name) {
    case "approve":
      return t("approve.title");
    case "settings":
    case "conversation":
      return t("nav.settings");
    case "chat":
      return t("nav.chat");
    case "page":
      return page ? text(page.title, locale) : t("app.name");
    default:
      return t("nav.home");
  }
}

function View({ route }: { route: Route }): ReactNode {
  switch (route.name) {
    case "approve":
      return (
        <Page>
          <Approve code={route.code} />
        </Page>
      );
    case "settings":
      return (
        <Page>
          <Settings />
        </Page>
      );
    case "page":
      return <PluginPage id={route.id} path={route.path} />;
    case "conversation":
      return (
        <Page>
          <ConversationPage id={route.id} />
        </Page>
      );
    case "chat":
      return (
        <Page>
          <Chat />
        </Page>
      );
    default:
      // Full width: the grid's columns follow the main column.
      return (
        <div className="p-4 md:p-6">
          <Dashboard />
        </div>
      );
  }
}

function PluginPage({ id, path }: { id: string; path: string[] }) {
  const t = useHub((s) => s.t);
  const page = useHub((s) => s.pages.find((p) => p.id === id));
  const key = path.join("/");
  const route = useMemo(
    () => ({
      path: key ? key.split("/") : [],
      href: (to: string[]) => href({ name: "page", id, path: to }),
      navigate: (to: string[]) => navigate({ name: "page", id, path: to }),
    }),
    [id, key],
  );
  if (!page) return <p className="p-6 text-center text-muted-foreground">{t("home.empty")}</p>;
  return (
    <Page>
      <PageRouteContext.Provider value={route}>
        <PageSlot page={page} />
      </PageRouteContext.Provider>
    </Page>
  );
}
