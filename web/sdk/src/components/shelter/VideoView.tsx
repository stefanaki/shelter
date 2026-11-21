// The picture of a `video` entity (a camera, a screen), wherever it shows: live, or a still
// that renews while on screen. Live, it starts muted (browsers block sound that starts by
// itself). Full screen is the browser's own (the system player on an iPhone, which can't make
// anything else full screen), else the picture fills the app. While the home has a screen,
// "Play on TV" shows the camera there (`screen.watch`).
import { ArrowsIn, ArrowsOut, Play, SpeakerHigh, SpeakerX, Television } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { EntityOut, Video } from "../../api.gen";
import { stateOf, useAction } from "../../hooks";
import { defineMessages } from "../../i18n";
import { cn } from "../../lib/utils";
import { ratioOf, snapshotUrl, useOnScreen, useStream } from "../../media/stream";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import { IconButton } from "./IconButton";
import { PlayerPicker, useScreenPick } from "./PlayerPicker";
import { Frame, Note, PICTURE } from "./VideoFrame";

/** How often a still renews while on screen. */
export const STILL_EVERY_MS = 30_000;

const useT = defineMessages({
  en: {
    "video.live": "Live",
    "video.starting": "Starting…",
    "video.failed": "The picture isn't coming through.",
    "video.retry": "Try again",
    "video.unmute": "Turn the sound on",
    "video.mute": "Turn the sound off",
    "video.fullscreen": "Full screen",
    "video.exitFullscreen": "Leave full screen",
    "video.playOnTv": "Play on TV",
    "video.play": "Play",
  },
  el: {
    "video.live": "Ζωντανά",
    "video.starting": "Ξεκινά…",
    "video.failed": "Η εικόνα δεν έρχεται.",
    "video.retry": "Ξανά",
    "video.unmute": "Άνοιγμα ήχου",
    "video.mute": "Κλείσιμο ήχου",
    "video.fullscreen": "Πλήρης οθόνη",
    "video.exitFullscreen": "Έξοδος από πλήρη οθόνη",
    "video.playOnTv": "Αναπαραγωγή στην τηλεόραση",
    "video.play": "Αναπαραγωγή",
  },
});

export interface VideoViewProps {
  entity: EntityOut;
  /** A still from the stream, renewed while on screen, in place of the live picture. */
  still?: boolean;
  /** Take the parent's height (a card's body) and letterbox the picture in it. Otherwise
   * the frame takes the picture's shape at the parent's width. */
  fill?: boolean;
  className?: string;
}

export function VideoView({ still, ...props }: VideoViewProps) {
  return still ? <Still {...props} /> : <Live {...props} />;
}

/** The browser's full screen (the frame itself), or a copy of the player over the app. */
type Full = "browser" | "app" | null;

function Live({ entity, fill, className }: Omit<VideoViewProps, "still">) {
  const [full, setFull] = useState<Full>(null);
  const [muted, setMuted] = useState(true);
  useEffect(() => {
    const sync = () => {
      if (!document.fullscreenElement) setFull((f) => (f === "browser" ? null : f)); // left with Esc or a gesture
    };
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);
  const leave = () => {
    if (full === "browser" && document.fullscreenElement) void document.exitFullscreen?.();
    setFull(null);
  };
  const shared = { entity, full, muted, onSound: () => setMuted((m) => !m), onFull: setFull, onLeave: leave };
  return (
    <>
      <Player {...shared} fill={fill} className={className} />
      {/* A fixed frame inside a dialog would fill only the dialog (its transform holds it),
          so the app-wide one is a second player on the body, filling it. */}
      {full === "app" && createPortal(<Player {...shared} overApp fill />, document.body)}
    </>
  );
}

interface PlayerProps {
  entity: EntityOut;
  full: Full;
  /** The copy over the app; the one in place pauses meanwhile. */
  overApp?: boolean;
  fill?: boolean;
  className?: string;
  muted: boolean;
  onSound(): void;
  onFull(how: Exclude<Full, null>): void;
  onLeave(): void;
}

function Player({ entity, full, overApp = false, fill, className, muted, onSound, onFull, onLeave }: PlayerProps) {
  const t = useT();
  const v = stateOf<Video>(entity);
  const box = useRef<HTMLDivElement | null>(null);
  const onScreen = useOnScreen(box);
  const active = onScreen && (overApp || full !== "app");
  const s = useStream(entity, active);
  const hasAudio = Boolean(v?.audio) && s.method !== "mjpeg";
  const isFull = overApp || full === "browser";

  const enterFull = () => {
    const el = box.current;
    if (el && typeof el.requestFullscreen === "function" && document.fullscreenEnabled !== false) {
      el.requestFullscreen().then(
        () => onFull("browser"),
        () => onFull("app"),
      );
      return;
    }
    const video = s.videoRef.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    if (video?.webkitEnterFullscreen && s.method !== "mjpeg") {
      video.webkitEnterFullscreen(); // iPhone: its own player, sound button included
      return;
    }
    onFull("app");
  };
  useEffect(() => {
    if (s.videoRef.current) s.videoRef.current.muted = muted;
  }, [muted, s.videoRef, s.status]);

  // The frame takes the picture's shape: the stream's size until the picture says.
  const [shape, setShape] = useState<number | null>(null);
  const measure = (w: number, h: number) => {
    if (w > 0 && h > 0) setShape(h / w);
  };
  const note = s.status === "failed" ? (s.error ?? v?.error ?? t("video.failed")) : null;
  return (
    <Frame
      ref={box}
      kind="live"
      ratio={shape ?? ratioOf(v?.size)}
      fill={fill}
      full={isFull}
      method={s.method}
      className={className}
    >
      {active && s.method && s.method !== "mjpeg" && (
        <video
          ref={s.videoRef}
          className={PICTURE}
          muted={muted}
          autoPlay
          playsInline
          disablePictureInPicture
          onLoadedMetadata={(e) => measure(e.currentTarget.videoWidth, e.currentTarget.videoHeight)}
          onResize={(e) => measure(e.currentTarget.videoWidth, e.currentTarget.videoHeight)}
        />
      )}
      {s.mjpeg && (
        <img
          key={s.mjpeg.src}
          src={s.mjpeg.src}
          alt=""
          className={PICTURE}
          onLoad={(e) => {
            measure(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight);
            s.mjpeg?.onLoad();
          }}
          onError={s.mjpeg.onError}
        />
      )}
      {s.status === "live" && (
        <Badge variant="destructive" className="absolute left-3 top-3 uppercase tracking-wider">
          {t("video.live")}
        </Badge>
      )}
      {s.status === "starting" && <Note>{t("video.starting")}</Note>}
      {note !== null && (
        <Note>
          <span>{note}</span>
          <Button variant="outline" size="sm" onClick={s.retry}>
            {t("video.retry")}
          </Button>
        </Note>
      )}
      {/* Above the notes: a camera can go to the TV while it does not show here. No popover
          shows over the browser's full screen. */}
      <div className="absolute bottom-3 right-3 flex gap-2">
        {!isFull && <PlayOnTv video={entity.id} />}
        {s.status === "live" && hasAudio && (
          <IconButton
            icon={muted ? SpeakerX : SpeakerHigh}
            label={muted ? t("video.unmute") : t("video.mute")}
            variant="secondary"
            onClick={onSound}
          />
        )}
        {s.status === "live" && (
          <IconButton
            icon={isFull ? ArrowsIn : ArrowsOut}
            label={isFull ? t("video.exitFullscreen") : t("video.fullscreen")}
            variant="secondary"
            onClick={isFull ? onLeave : enterFull}
          />
        )}
      </div>
    </Frame>
  );
}

/** "Play on TV": a screen picked among them shows the camera, while there is one. */
function PlayOnTv({ video }: { video: string }) {
  const t = useT();
  const call = useAction();
  const pick = useScreenPick();
  const [open, setOpen] = useState(false);
  if (pick.players.length === 0) return null;
  const watch = () => {
    setOpen(false);
    if (pick.player) void call("screen.watch", { player: pick.player, video }).catch(() => undefined);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <IconButton icon={Television} label={t("video.playOnTv")} variant="secondary" />
      </PopoverTrigger>
      <PopoverContent align="end" className="flex flex-col gap-3">
        <PlayerPicker {...pick} />
        <Button onClick={watch} disabled={!pick.player}>
          <Play aria-hidden />
          {t("video.play")}
        </Button>
      </PopoverContent>
    </Popover>
  );
}

/** A photo from the stream, taken again every STILL_EVERY_MS while on screen. A failed one
 * says so until the next one arrives. */
function Still({ entity, fill, className }: Omit<VideoViewProps, "still">) {
  const t = useT();
  const v = stateOf<Video>(entity);
  const box = useRef<HTMLDivElement | null>(null);
  const onScreen = useOnScreen(box);
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [shape, setShape] = useState<number | null>(null);
  const [round, setRound] = useState(0);
  const id = entity.id;
  useEffect(() => {
    if (!onScreen) return;
    const take = () => setSrc(snapshotUrl(id));
    take();
    const timer = setInterval(take, STILL_EVERY_MS);
    return () => clearInterval(timer);
  }, [id, onScreen, round]);
  return (
    <Frame ref={box} kind="still" ratio={shape ?? ratioOf(v?.size)} fill={fill} className={className}>
      {src && (
        <img
          src={src}
          alt=""
          className={cn(PICTURE, failed && "invisible")}
          onLoad={(e) => {
            const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
            if (w > 0 && h > 0) setShape(h / w);
            setFailed(false);
          }}
          onError={() => setFailed(true)}
        />
      )}
      {failed && (
        <Note>
          <span>{v?.error ?? t("video.failed")}</span>
          <Button variant="outline" size="sm" onClick={() => setRound((n) => n + 1)}>
            {t("video.retry")}
          </Button>
        </Note>
      )}
    </Frame>
  );
}
