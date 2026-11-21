// The camera's live picture with its status and photos: its detail, and its page.
import {
  Button,
  Inline,
  intlTag,
  Photo,
  snapshotUrl,
  Stack,
  stateOf,
  Text,
  useEntity,
  useLocale,
  VideoView,
  type EntityOut,
  type Video,
} from "@shelter/sdk";
import { Camera as CameraIcon, DownloadSimple } from "@phosphor-icons/react";
import { useState } from "react";
import { useT } from "./i18n";

export function Camera({ entity }: { entity: EntityOut }) {
  const t = useT();
  const v = stateOf<Video>(entity);
  const [photo, setPhoto] = useState<{ url: string; at: Date } | null>(null);
  const status = v?.error ?? (v?.streaming ? t("camera.on", { n: v.viewers ?? 0 }) : t("camera.off"));
  return (
    <Stack gap={3}>
      <VideoView entity={entity} />
      <Inline justify="between" gap={3} wrap>
        <Text role="meta">{status}</Text>
        <Button variant="outline" size="sm" onClick={() => setPhoto({ url: snapshotUrl(entity.id), at: new Date() })}>
          <CameraIcon aria-hidden />
          {t("camera.photo")}
        </Button>
      </Inline>
      <Text role="meta">{t("camera.private")}</Text>
      {photo && <Taken photo={photo} />}
    </Stack>
  );
}

function Taken({ photo }: { photo: { url: string; at: Date } }) {
  const t = useT();
  const tag = intlTag(useLocale());
  const taken = t("camera.photoTaken", { time: photo.at.toLocaleTimeString(tag) });
  return (
    <Stack gap={2}>
      <Inline justify="between" gap={3}>
        <Text role="meta">{taken}</Text>
        <Button asChild variant="ghost" size="sm">
          <a href={photo.url} download={`camera-${photo.at.toISOString().slice(0, 19)}.jpg`}>
            <DownloadSimple aria-hidden />
            {t("camera.save")}
          </a>
        </Button>
      </Inline>
      <Photo src={photo.url} alt={taken} />
    </Stack>
  );
}

/** `page` is `<connection>.camera`, the camera entity's id too. The shell's header holds
 * its title. */
export function CameraPage({ page }: { page: string }) {
  const entity = useEntity(page);
  return entity ? <Camera entity={entity} /> : null;
}
