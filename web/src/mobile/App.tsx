// The shell on phones and desktops: pairing, the splash, then the frame around the view the
// route names.
import { EmptyState, MD_UP, OpenPageContext, Page, PageRouteContext, useMediaQuery } from "@shelter/sdk";
import { Button } from "@shelter/sdk/ui/button";
import { SignpostIcon } from "@phosphor-icons/react";
import { useEffect, useMemo, type ReactNode } from "react";
import { Chat, ChatActions } from "../chat/Chat";
import { reconnect, useHub } from "../core/hub";
import { href, navigate, useRoute, type Route } from "../core/router";
import { text } from "../core/view";
import { CatalogPanel, CatalogSheet } from "../dashboard/Catalog";
import { CatalogDnd } from "../dashboard/drag";
import { Dashboard, DashboardActions } from "../dashboard/Dashboard";
import { OffersProvider, useOffers } from "../dashboard/offers";
import { useDashboard } from "../dashboard/store";
import { DetailDialog, useDetail } from "../host/Detail";
import { Splash } from "../host/Connection";
import { PairingScreen } from "../host/PairingScreen";
import { PageSlot } from "../host/Slot";
import { WebPlayer } from "../player/Player";
import { Approve } from "./Approve";
import { Frame } from "./Frame";
import { MiniPlayer } from "./MiniPlayer";
import { CommandPalette, PaletteButton } from "./Palette";
import { useNav } from "./nav";
import { Settings } from "./settings/Settings";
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
    return <PairingScreen onPaired={reconnect} note={note} />;
  }
  if (!everOnline) return <Splash />;
  return (
    <>
      <Shell route={route} />
      <WebPlayer />
      <Toasts />
    </>
  );
}

export function Shell({ route }: { route: Route }) {
  return (
    <OpenPageContext.Provider value={openPage}>
      <OffersProvider>
        <ShellFrame route={route} />
      </OffersProvider>
    </OpenPageContext.Provider>
  );
}

function openPage(id: string, path: string[] = []): void {
  useDetail.getState().close();
  navigate({ name: "page", id, path });
}

function ShellFrame({ route }: { route: Route }) {
  const nav = useNav(route);
  const title = useTitle(route);
  const home = route.name === "home";
  const chat = route.name === "chat";
  const editing = useDashboard((s) => s.editing && home);
  const wide = useMediaQuery(MD_UP);
  useDoneOffHome(home);
  useCloseDetailOnRoute(route);
  return (
    <CatalogDnd>
      <Frame
        nav={nav}
        title={title}
        actions={
          <>
            {home && <DashboardActions />}
            {chat && <ChatActions conversation={route.conversation} />}
            <PaletteButton />
          </>
        }
        center={chat || !wide ? undefined : <MiniPlayer form="pill" />}
        aside={editing ? <CatalogPanel /> : undefined}
        footer={chat || wide ? undefined : <MiniPlayer form="dock" />}
        scroll={!chat}
      >
        <View route={route} />
        {home && <CatalogSheet />}
        <CommandPalette nav={nav} />
        <DetailDialog />
      </Frame>
    </CatalogDnd>
  );
}

/** Leaving Home ends edit mode, so the layout is stored and does not wait for Done. */
function useDoneOffHome(home: boolean): void {
  const { offers } = useOffers();
  useEffect(() => {
    const { editing, done } = useDashboard.getState();
    if (!home && editing) done(offers);
  }, [home, offers]);
}

/** A detail stays over its own view only: Back, or any other way off it, closes it. */
function useCloseDetailOnRoute(route: Route): void {
  const at = href(route);
  useEffect(() => useDetail.getState().close(), [at]);
}

function useTitle(route: Route): string {
  const t = useHub((s) => s.t);
  const locale = useHub((s) => s.locale);
  const page = useHub((s) => (route.name === "page" ? s.pages.find((p) => p.id === route.id) : undefined));
  switch (route.name) {
    case "approve":
      return t("approve.title");
    case "settings":
      return t("nav.settings");
    case "chat":
      return t("nav.chat");
    case "page":
      return page ? text(page.title, locale) : t("app.name");
    case "missing":
      return t("missing.title");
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
          <Settings tab={route.tab} />
        </Page>
      );
    case "page":
      return <PluginPage id={route.id} path={route.path} />;
    case "chat":
      return <Chat conversation={route.conversation} />;
    case "missing":
      return <NotFound />;
    default:
      // Full width: the grid's columns follow the main column.
      return (
        <div className="p-4 md:p-6">
          <Dashboard />
        </div>
      );
  }
}

function NotFound() {
  const t = useHub((s) => s.t);
  return (
    <Page>
      <EmptyState
        icon={SignpostIcon}
        title={t("missing.title")}
        description={t("missing.text")}
        action={
          <Button asChild variant="secondary">
            <a href={href({ name: "home" })}>{t("missing.home")}</a>
          </Button>
        }
      />
    </Page>
  );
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
