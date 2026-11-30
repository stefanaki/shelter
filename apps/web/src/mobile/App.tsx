// The shell on phones and desktops: pairing, the splash, then the frame around the view the
// route names.
import {
  ListCache,
  ListCacheContext,
  MediaClientContext,
  useMediaConnection,
  type MediaClient,
} from "@shelter/media";
import {
  EmptyState,
  MD_UP,
  Page,
  PageRouteContext,
  useMediaQuery,
  type PageRoute,
} from "@shelter/sdk";
import { Button } from "@shelter/sdk/ui/button";
import { SignpostIcon } from "@phosphor-icons/react";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useStore } from "zustand";
import { Chat, ChatActions } from "../chat/Chat";
import { historyMarks, type HistoryMarks } from "../core/history";
import { reconnect, screenClient, useHub } from "../core/hub";
import { href, navigate, useRoute, type Route } from "../core/router";
import { pageId, pageTitle } from "../core/view";
import { CatalogPanel, CatalogSheet } from "../dashboard/Catalog";
import { CatalogDnd } from "../dashboard/drag";
import { Dashboard, DashboardActions } from "../dashboard/Dashboard";
import { OffersProvider, useOffers } from "../dashboard/offers";
import { useDashboard } from "../dashboard/store";
import { DetailDialog, useDetail } from "../host/Detail";
import { Splash } from "../host/Connection";
import { PairingScreen } from "../host/PairingScreen";
import { useScrollMemory } from "../host/scrollMemory";
import { OpenConnectionPageContext, PageSlot } from "../host/Slot";
import { WebPlayer } from "../player/Player";
import { mediaConnection } from "../player/screen";
import { System } from "../system/System";
import { Approve } from "./Approve";
import { Frame } from "./Frame";
import { MiniPlayer } from "./MiniPlayer";
import { CommandPalette, PaletteButton } from "./Palette";
import { useNav } from "./nav";
import { Settings, SettingsActions } from "./settings/Settings";
import { Toasts } from "./Toasts";

export function MobileApp() {
  const status = useHub((s) => s.status);
  const everOnline = useHub((s) => s.everOnline);
  const t = useHub((s) => s.t);
  const route = useRoute();

  if (status === "unpaired") {
    // Someone scanned another device's QR with a phone that isn't paired: say why they
    // see a pairing screen instead of the approve page.
    const note =
      route.name === "approve" ? t("pair.approveNeedsOwner") : undefined;
    return <PairingScreen onPaired={reconnect} note={note} />;
  }
  if (!everOnline) return <Splash />;
  return (
    <>
      <Shell route={route} />
      <Toasts />
    </>
  );
}

/** What the shell keeps while it runs (docs/ui.md §8.1): the history entries' marks, the
 * main column's scroll position per entry, and each page's list cache. */
interface Memory {
  marks: HistoryMarks;
  scroll: Map<string, number>;
  lists: Map<string, ListCache>;
}

export function Shell({ route }: { route: Route }) {
  const [memory] = useState<Memory>(() => ({
    marks: historyMarks(),
    scroll: new Map(),
    lists: new Map(),
  }));
  useEffect(() => memory.marks.start(), [memory]);
  return (
    <OpenConnectionPageContext.Provider value={openPage}>
      <ForMedia>
        <OffersProvider>
          <ShellFrame route={route} memory={memory} />
        </OffersProvider>
        <WebPlayer />
      </ForMedia>
    </OpenConnectionPageContext.Provider>
  );
}

/** Tells the media parts the running media connection, whose routes serve art and live
 * pictures, and the player this client is. */
function ForMedia({ children }: { children: ReactNode }) {
  const connection = useHub((s) => mediaConnection(s.connections));
  const ownPlayer = useStore(screenClient.state, (s) => s.player);
  const client = useMemo<MediaClient>(
    () => ({ connection, ownPlayer }),
    [connection, ownPlayer],
  );
  return (
    <MediaClientContext.Provider value={client}>
      {children}
    </MediaClientContext.Provider>
  );
}

function openPage(connection: string, page: string, path: string[] = []): void {
  useDetail.getState().close();
  navigate({ name: "page", id: pageId(connection, page), path });
}

function ShellFrame({ route, memory }: { route: Route; memory: Memory }) {
  const nav = useNav(route);
  const mark = useSyncExternalStore(
    memory.marks.subscribe,
    memory.marks.current,
  );
  const main = useRef<HTMLDivElement | null>(null);
  useScrollMemory(main, mark.key, memory.scroll);
  const title = useTitle(route);
  const home = route.name === "home";
  const chat = route.name === "chat";
  const system = route.name === "system";
  const editing = useDashboard((s) => s.editing && home);
  const wide = useMediaQuery(MD_UP);
  // Architecture §8.
  const mini = useMediaConnection() !== null && !chat;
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
            {route.name === "settings" && <SettingsActions />}
            <PaletteButton />
          </>
        }
        center={mini && wide ? <MiniPlayer form="pill" /> : undefined}
        aside={editing ? <CatalogPanel /> : undefined}
        footer={mini && !wide ? <MiniPlayer form="dock" /> : undefined}
        scroll={!chat && !system}
        mainRef={main}
      >
        <View route={route} memory={memory} />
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
  const page = useHub((s) =>
    route.name === "page" ? s.pages.find((p) => p.id === route.id) : undefined,
  );
  switch (route.name) {
    case "approve":
      return t("approve.title");
    case "page":
      return page ? pageTitle(page, locale, t) : t("app.name");
    case "settings":
      return t("nav.settings");
    case "system":
      return t("nav.system");
    case "chat":
      return t("nav.chat");
    case "missing":
      return t("missing.title");
    default:
      return t("nav.home");
  }
}

function View({ route, memory }: { route: Route; memory: Memory }): ReactNode {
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
    case "system":
      return <SystemView />;
    case "page":
      return <PluginPage id={route.id} path={route.path} memory={memory} />;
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

/** Owners only: the hub tells a guest nothing on its channel. */
function SystemView() {
  const owner = useHub((s) => s.client?.role === "owner");
  return owner ? <System /> : <NotFound />;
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

function PluginPage({
  id,
  path,
  memory,
}: {
  id: string;
  path: string[];
  memory: Memory;
}) {
  const t = useHub((s) => s.t);
  const page = useHub((s) => s.pages.find((p) => p.id === id));
  // One string, so an equal path keeps the route; JSON, as a part may hold a "/".
  const key = JSON.stringify(path);
  const route = useMemo<PageRoute>(
    () => ({
      path: JSON.parse(key) as string[],
      href: (to) => href({ name: "page", id, path: to }),
      navigate: (to) => navigate({ name: "page", id, path: to }),
      replace: (to) =>
        memory.marks.replace(href({ name: "page", id, path: to })),
      back: (fallback) =>
        memory.marks.back(href({ name: "page", id, path: fallback })),
    }),
    [id, key, memory],
  );
  const lists = listCache(memory, id);
  if (!page)
    return (
      <p className="p-6 text-center text-muted-foreground">{t("home.empty")}</p>
    );
  return (
    <Page>
      <PageRouteContext.Provider value={route}>
        <ListCacheContext.Provider value={lists}>
          <PageSlot page={page} />
        </ListCacheContext.Provider>
      </PageRouteContext.Provider>
    </Page>
  );
}

function listCache(memory: Memory, page: string): ListCache {
  let lists = memory.lists.get(page);
  if (!lists) {
    lists = new ListCache();
    memory.lists.set(page, lists);
  }
  return lists;
}
