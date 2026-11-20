// The media browser: any `media_source`, on the phone and the TV (ARCHITECTURE §8.1 layer 3).
// Posters, drill-down (library -> series -> season), search, and a sheet to play an item on
// a player (the source's default preselected).
import {
  FocusContext,
  pause,
  resume,
  setFocus,
  useFocusable,
} from "@noriginmedia/norigin-spatial-navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import type { MediaItem, MediaPage } from "../api.gen";
import { useBackHandler } from "../back";
import { useHost } from "../host";
import { useAction } from "../hooks";
import { useMediaT } from "./messages";
import {
  browse,
  clock,
  imageUrl,
  pickPlayer,
  playersFor,
  progressOf,
  search,
  useDefaultPlayers,
} from "./media";
import { Pressable, reveal } from "../ui/controls";

type Surface = "tv" | "mobile";

interface Level {
  node: string | null;
  title: string;
  query?: string;
}

const POSTER_WIDTH = { tv: 320, mobile: 240 };

export function MediaBrowser({ source, surface }: { source: string; surface: Surface }) {
  const t = useMediaT();
  const sourceName = useHost((s) => s.entities[source]?.name ?? source);
  const [stack, setStack] = useState<Level[]>([{ node: null, title: sourceName }]);
  const [items, setItems] = useState<MediaItem[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<MediaItem | null>(null);
  const level = stack[stack.length - 1] ?? stack[0]!;
  const seq = useRef(0);
  const defaults = useDefaultPlayers(); // loaded now, so the sheet opens with it

  const load = useCallback(
    async (lvl: Level, cursor: string | null) => {
      const mine = ++seq.current;
      setLoading(true);
      setFailed(false);
      try {
        const page: MediaPage = lvl.query
          ? await search(source, lvl.query, cursor)
          : await browse(source, lvl.node, cursor);
        if (mine !== seq.current) return;
        setItems((prev) => (cursor ? [...prev, ...page.items] : page.items));
        setNext(page.next ?? null);
      } catch {
        if (mine === seq.current) setFailed(true);
      } finally {
        if (mine === seq.current) setLoading(false);
      }
    },
    [source],
  );

  useEffect(() => {
    setItems([]);
    setNext(null);
    void load(level, null);
  }, [level, load]);

  const enter = (item: MediaItem) => {
    if (item.browsable && !item.playable) setStack((s) => [...s, { node: item.id, title: item.title }]);
    else setOpen(item);
  };
  const up = () => setStack((s) => (s.length > 1 ? s.slice(0, -1) : s));
  const find = (query: string) => {
    const q = query.trim();
    if (q) setStack((s) => [...s.filter((l) => !l.query), { node: null, title: `“${q}”`, query: q }]);
  };

  useBackHandler(() => {
    if (open) {
      setOpen(null);
      return true;
    }
    if (stack.length > 1) {
      up();
      return true;
    }
    return false;
  });

  const { ref, focusKey } = useFocusable<object, HTMLElement>({ trackChildren: true, saveLastFocusedChild: true });
  return (
    <FocusContext.Provider value={focusKey}>
      <section ref={ref} className={`media media-${surface}`}>
        <header className="media-head">
          {stack.length > 1 && surface === "mobile" && (
            <button type="button" className="media-up" onClick={up} aria-label={t("media.back")}>
              ‹
            </button>
          )}
          <h1 className="media-title">{level.title}</h1>
          <SearchField surface={surface} onSearch={find} />
        </header>
        {failed ? (
          <p className="muted center">{t("media.failed")}</p>
        ) : !loading && items.length === 0 ? (
          <p className="muted center">{t("media.empty")}</p>
        ) : (
          <div className="media-grid">
            {items.map((item) => (
              <Tile key={item.id} item={item} surface={surface} onPress={() => enter(item)} />
            ))}
          </div>
        )}
        {loading && <p className="muted center">{t("player.loading")}</p>}
        {next && !loading && (
          <Pressable className="media-more" onPress={() => void load(level, next)}>
            {t("media.more")}
          </Pressable>
        )}
        {open && (
          <ItemSheet
            item={open}
            source={source}
            surface={surface}
            preferred={defaults[source]}
            onClose={() => setOpen(null)}
            onBrowse={() => {
              setOpen(null);
              setStack((s) => [...s, { node: open.id, title: open.title }]);
            }}
          />
        )}
      </section>
    </FocusContext.Provider>
  );
}

function Tile({ item, surface, onPress }: { item: MediaItem; surface: Surface; onPress(): void }) {
  const src = imageUrl(item.source, item.image, POSTER_WIDTH[surface]);
  const progress = progressOf(item);
  return (
    <Pressable className={`media-tile kind-${item.kind}`} onPress={onPress} label={item.title}>
      <span className="media-poster">
        {src ? <img src={src} alt="" loading="lazy" /> : <span className="media-initial">{item.title.slice(0, 1)}</span>}
        {item.played && <span className="media-played">✓</span>}
        {progress !== null && (
          <span className="media-progress">
            <span style={{ width: `${(progress * 100).toFixed(1)}%` }} />
          </span>
        )}
      </span>
      <span className="media-name">{item.title}</span>
      {item.subtitle && <span className="media-sub">{item.subtitle}</span>}
    </Pressable>
  );
}

function SearchField({ surface, onSearch }: { surface: Surface; onSearch(q: string): void }) {
  const t = useMediaT();
  const input = useRef<HTMLInputElement>(null);
  // On the TV, OK on the field opens the on-screen keyboard (focusing the input).
  const { ref, focused } = useFocusable<object, HTMLLabelElement>({
    onEnterPress: () => input.current?.focus(),
    onFocus: reveal,
  });
  return (
    <form
      className="media-search"
      onSubmit={(e) => {
        e.preventDefault();
        onSearch(input.current?.value ?? "");
        if (surface === "tv") input.current?.blur();
      }}
    >
      <label ref={ref} className={focused ? "focused" : undefined}>
        <input
          ref={input}
          type="search"
          placeholder={t("media.search")}
          enterKeyHint="search"
          // TV: while typing, the remote's arrows and OK belong to the field and the
          // on-screen keyboard, not to spatial navigation (which would eat Enter).
          onFocus={surface === "tv" ? () => pause() : undefined}
          onBlur={surface === "tv" ? () => resume() : undefined}
          onKeyDown={(e) => {
            if (e.key !== "Enter" && e.keyCode !== 13) return;
            e.preventDefault();
            e.stopPropagation();
            onSearch(input.current?.value ?? "");
            if (surface === "tv") input.current?.blur();
          }}
        />
      </label>
    </form>
  );
}

function ItemSheet({
  item,
  source,
  surface,
  preferred,
  onClose,
  onBrowse,
}: {
  item: MediaItem;
  source: string;
  surface: Surface;
  preferred: string | undefined;
  onClose(): void;
  onBrowse(): void;
}) {
  const t = useMediaT();
  const call = useAction();
  // Only the players: other entities' updates (positions, polls) don't re-render the sheet.
  const players = useHost(
    useShallow((s) => {
      const from = s.entities[source];
      return from ? playersFor(from, Object.values(s.entities)) : [];
    }),
  );
  const [player, setPlayer] = useState<string | null>(null);
  const chosen = player ?? pickPlayer(players, preferred);
  const { ref, focusKey } = useFocusable<object, HTMLDivElement>({
    focusKey: "media-sheet",
    isFocusBoundary: true,
    trackChildren: true,
  });
  useEffect(() => {
    const id = requestAnimationFrame(() => void setFocus("media-sheet"));
    return () => cancelAnimationFrame(id);
  }, []);

  const play = (resume: boolean) => {
    if (!chosen) return;
    onClose();
    void call("media.play", { player: chosen, item: item.id, resume }).catch(() => undefined);
  };
  const src = imageUrl(item.source, item.image, POSTER_WIDTH[surface]);
  return (
    <FocusContext.Provider value={focusKey}>
      <div className="media-sheet-backdrop" onClick={onClose}>
        <div ref={ref} className="media-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={item.title}>
          {src && <img className="media-sheet-poster" src={src} alt="" />}
          <div className="media-sheet-body">
            <h2>{item.title}</h2>
            <p className="muted">
              {[item.subtitle, item.duration ? clock(item.duration) : null].filter(Boolean).join(" · ")}
            </p>
            {players.length > 1 && (
              <div className="media-players" role="group" aria-label={t("media.playOn")}>
                <span className="muted">{t("media.playOn")}</span>
                {players.map((p) => (
                  <Pressable key={p.id} className="chip" active={p.id === chosen} onPress={() => setPlayer(p.id)}>
                    {p.name}
                  </Pressable>
                ))}
              </div>
            )}
            {!chosen ? (
              <p className="muted">{t("media.noPlayer")}</p>
            ) : (
              <div className="actions">
                {item.resume ? (
                  <>
                    <Pressable className="button primary" focusKey="media-play" onPress={() => play(true)}>
                      {t("media.resume", { time: clock(item.resume) })}
                    </Pressable>
                    <Pressable className="button" onPress={() => play(false)}>
                      {t("media.fromStart")}
                    </Pressable>
                  </>
                ) : (
                  <Pressable className="button primary" focusKey="media-play" onPress={() => play(false)}>
                    {players.length === 1 || !chosen
                      ? t("media.play")
                      : t("media.playOnPlayer", { player: players.find((p) => p.id === chosen)?.name ?? chosen })}
                  </Pressable>
                )}
                {item.browsable && (
                  <Pressable className="button" onPress={onBrowse}>
                    {t("media.open")}
                  </Pressable>
                )}
                {surface === "mobile" && (
                  <Pressable className="button" onPress={onClose}>
                    {t("media.close")}
                  </Pressable>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </FocusContext.Provider>
  );
}
