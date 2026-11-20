// The webcam's card (its live picture, e.g. in the assistant's replies) and its page (a large
// live picture and photos). The picture is the SDK's VideoView: the hub serves the stream.
import {
  CardShell,
  intlTag,
  PageTitle,
  Pressable,
  snapshotUrl,
  stateOf,
  useEntity,
  useLocale,
  VideoView,
  type EntityOut,
  type PluginUi,
  type Video,
} from "@shelter/sdk";
import { Video as VideoIcon } from "lucide-react";
import { useState } from "react";
import css from "./camera.module.css";
import { useT } from "./i18n";

export default {
  sizes: { video: { min: [3, 2], default: [4, 3], max: [8, 6] } },
  icon: () => VideoIcon,
  card: ({ entity }) => <CameraCard entity={entity} />,
  page: ({ page }) => <CameraPage page={page} />,
} satisfies PluginUi;

function CameraCard({ entity }: { entity: EntityOut }) {
  const t = useT();
  const v = stateOf<Video>(entity);
  const status = v?.error ?? (v?.streaming ? t("camera.on", { n: v.viewers ?? 0 }) : t("camera.off"));
  return (
    <CardShell entity={entity} subtitle={status}>
      <VideoView entity={entity} />
    </CardShell>
  );
}

/** `page` is `<connection>.camera`, the camera entity's id too. */
function CameraPage({ page }: { page: string }) {
  const t = useT();
  const tag = intlTag(useLocale());
  const entity = useEntity(page);
  const [photo, setPhoto] = useState<{ url: string; at: Date } | null>(null);
  const take = () => setPhoto({ url: snapshotUrl(page), at: new Date() });
  return (
    <div className={css.page}>
      <PageTitle>{entity?.name ?? page}</PageTitle>
      {entity && <CameraCard entity={entity} />}
      <div className={css.actions}>
        <Pressable className="button primary" onPress={take}>
          {t("camera.photo")}
        </Pressable>
        <span className="muted small">{t("camera.private")}</span>
      </div>
      {photo && (
        <figure className={css.photo}>
          <figcaption className="muted">
            {t("camera.photoTaken", { time: photo.at.toLocaleTimeString(tag) })} ·{" "}
            <a href={photo.url} download={`camera-${photo.at.toISOString().slice(0, 19)}.jpg`}>
              {t("camera.save")}
            </a>
          </figcaption>
          <img src={photo.url} alt="" />
        </figure>
      )}
    </div>
  );
}
