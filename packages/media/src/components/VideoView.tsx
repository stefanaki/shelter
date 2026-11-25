// The picture of a stream source (a camera) where it sits: live while on screen, or a still
// renewed while on screen. It only shows: a click plays the source on this device's player
// (`media.player.play`), whose full-screen view has the sound, full screen and "Play on…".
import {
  Badge,
  Button,
  cn,
  defineMessages,
  stateOf,
  type Entity,
} from "@shelter/sdk";
import { useEffect, useRef, useState } from "react";
import { useMediaConnection, useOwnPlayer } from "../client";
import { media } from "../operations";
import {
  liveStream,
  ratioOf,
  snapshotUrl,
  useOnScreen,
  type PictureStatus,
} from "../stream";
import {
  IDLE,
  StreamPlayer,
  type Playback,
  type StreamPlayerHandle,
} from "./StreamPlayer";
import { Frame, Note, PICTURE } from "./VideoFrame";

/** How often a still renews while on screen. */
export const STILL_EVERY_MS = 30_000;

const useT = defineMessages({
  en: {
    "video.live": "Live",
    "video.starting": "Starting…",
    "video.failed": "The picture isn't coming through.",
    "video.retry": "Try again",
    "video.watch": "Watch {name}",
  },
  el: {
    "video.live": "Ζωντανά",
    "video.starting": "Ξεκινά…",
    "video.failed": "Η εικόνα δεν έρχεται.",
    "video.retry": "Ξανά",
    "video.watch": "Προβολή: {name}",
  },
});

export interface VideoViewProps {
  entity: Entity;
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

function Live({ entity, fill, className }: Omit<VideoViewProps, "still">) {
  const t = useT();
  const v = stateOf<PictureStatus>(entity);
  const box = useRef<HTMLDivElement | null>(null);
  const player = useRef<StreamPlayerHandle | null>(null);
  const onScreen = useOnScreen(box);
  const [playback, setPlayback] = useState<Playback>(IDLE);
  // The frame takes the picture's shape: the stream's size until the picture says.
  const [shape, setShape] = useState<number | null>(null);
  const { state, method } = playback;
  const note =
    state === "failed"
      ? (playback.error ?? v?.error ?? t("video.failed"))
      : null;
  return (
    <Frame
      ref={box}
      kind="live"
      ratio={shape ?? ratioOf(v?.size)}
      fill={fill}
      method={method}
      className={className}
    >
      <StreamPlayer
        ref={player}
        stream={liveStream(entity)}
        active={onScreen}
        className={PICTURE}
        onPlayback={setPlayback}
        onShape={setShape}
      />
      {state === "playing" && (
        <Badge
          variant="destructive"
          className="absolute left-3 top-3 uppercase tracking-wider"
        >
          {t("video.live")}
        </Badge>
      )}
      <WatchHere entity={entity} />
      {state === "starting" && <Note>{t("video.starting")}</Note>}
      {note !== null && (
        <Note>
          <span>{note}</span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => player.current?.retry()}
          >
            {t("video.retry")}
          </Button>
        </Note>
      )}
    </Frame>
  );
}

/** The whole picture as a button that plays the camera on this device's player, while this
 * client is one. Under the notes, so "Try again" stays its own button. */
function WatchHere({ entity }: { entity: Entity }) {
  const t = useT();
  const own = useOwnPlayer();
  if (!own) return null;
  const watch = () =>
    void media
      .call(own, "media.player.play", { item: entity.id })
      .catch(() => undefined);
  return (
    <button
      type="button"
      aria-label={t("video.watch", { name: entity.name })}
      className="absolute inset-0 cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      onClick={watch}
    />
  );
}

/** A photo from the stream, taken again every STILL_EVERY_MS while on screen. A failed one
 * says so until the next one arrives. */
function Still({ entity, fill, className }: Omit<VideoViewProps, "still">) {
  const t = useT();
  const v = stateOf<PictureStatus>(entity);
  const box = useRef<HTMLDivElement | null>(null);
  const onScreen = useOnScreen(box);
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [shape, setShape] = useState<number | null>(null);
  const [round, setRound] = useState(0);
  const connection = useMediaConnection();
  const id = entity.id;
  useEffect(() => {
    if (!onScreen || connection === null) return;
    const take = () => setSrc(snapshotUrl(connection, id));
    take();
    const timer = setInterval(take, STILL_EVERY_MS);
    return () => clearInterval(timer);
  }, [connection, id, onScreen, round]);
  return (
    <Frame
      ref={box}
      kind="still"
      ratio={shape ?? ratioOf(v?.size)}
      fill={fill}
      className={className}
    >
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
      <WatchHere entity={entity} />
      {failed && (
        <Note>
          <span>{v?.error ?? t("video.failed")}</span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setRound((n) => n + 1)}
          >
            {t("video.retry")}
          </Button>
        </Note>
      )}
    </Frame>
  );
}
