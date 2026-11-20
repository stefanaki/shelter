import { NowPlayingBar, PageRouteContext, SurfaceContext } from "@shelter/sdk";
import type { Page } from "@shelter/sdk/v1";
import { useMemo } from "react";
import { ConnectionBanner, Notices } from "../host/Notices";
import { PairingScreen } from "../host/PairingScreen";
import { reconnect, useHub } from "../core/hub";
import { href, navigate, useRoute } from "../core/router";
import { text } from "../core/view";
import { Home as HomeRows, useHomeRows } from "../host/Home";
import { PageSlot } from "../host/Slot";
import { Approve } from "./Approve";
import { Chat } from "./Chat";
import { ConversationPage } from "./Conversation";
import { Settings } from "./Settings";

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
  if (!everOnline) {
    return (
      <main className="splash">
        <h1>{t("app.name")}</h1>
        <p className="muted">{t("conn.connecting")}</p>
      </main>
    );
  }
  return (
    <SurfaceContext.Provider value="mobile">
      <div className="mobile-app">
        <Header />
        <ConnectionBanner />
        <main className="mobile-main">
          {route.name === "approve" ? (
            <Approve code={route.code} />
          ) : route.name === "settings" ? (
            <Settings />
          ) : route.name === "page" ? (
            <PluginPage id={route.id} path={route.path} />
          ) : route.name === "conversation" ? (
            <ConversationPage id={route.id} />
          ) : route.name === "chat" ? (
            <Chat />
          ) : (
            <Home />
          )}
        </main>
        {route.name !== "chat" && <NowPlayingBar />}
        <Notices />
      </div>
    </SurfaceContext.Provider>
  );
}

function Header() {
  const t = useHub((s) => s.t);
  const owner = useHub((s) => s.client?.role === "owner");
  const pending = useHub((s) => s.pending?.length ?? 0);
  const pages = useHub((s) => s.pages);
  const locale = useHub((s) => s.locale);
  const route = useRoute();
  return (
    <header className="mobile-header">
      <a className="brand" href={href({ name: "home" })}>
        {t("app.name")}
      </a>
      <nav>
        {route.name !== "home" && <a href={href({ name: "home" })}>{t("nav.home")}</a>}
        {owner && route.name !== "chat" && <a href={href({ name: "chat" })}>{t("nav.chat")}</a>}
        {pages.map(
          (p) =>
            !(route.name === "page" && route.id === p.id && route.path.length === 0) && (
              <a key={p.id} href={href({ name: "page", id: p.id, path: [] })}>
                {text(p.title, locale)}
              </a>
            ),
        )}
        {owner && route.name !== "settings" && (
          <a href={href({ name: "settings" })}>
            {t("nav.settings")}
            {pending > 0 && <span className="badge">{pending}</span>}
          </a>
        )}
      </nav>
    </header>
  );
}

function Home() {
  const t = useHub((s) => s.t);
  const rows = useHomeRows();
  if (rows.length === 0) {
    return <p className="muted center">{t("home.empty")}</p>;
  }
  return <HomeRows rows={rows} />;
}

function PluginPage({ id, path }: { id: string; path: string[] }) {
  const t = useHub((s) => s.t);
  const page = useHub((s) => s.pages.find((p: Page) => p.id === id));
  const key = path.join("/");
  const route = useMemo(
    () => ({
      path: key ? key.split("/") : [],
      href: (to: string[]) => href({ name: "page", id, path: to }),
      navigate: (to: string[]) => navigate({ name: "page", id, path: to }),
    }),
    [id, key],
  );
  if (!page) return <p className="muted center">{t("home.empty")}</p>;
  return (
    <PageRouteContext.Provider value={route}>
      <PageSlot page={page} />
    </PageRouteContext.Provider>
  );
}
