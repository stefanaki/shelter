import { snapshotUrl, useMediaConnection, VideoView } from "@shelter/media";
import {
  Button,
  Inline,
  intlTag,
  Photo,
  Stack,
  stateOf,
  Text,
  useLocale,
  type Entity,
} from "@shelter/sdk";
import { CameraIcon, DownloadSimpleIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useT } from "./i18n";
import type { CameraState } from "./types.gen";

interface Taken {
  url: string;
  at: Date;
}

export function CameraDetail({ entity }: { entity: Entity }) {
  const t = useT();
  const camera = stateOf<CameraState>(entity);
  const connection = useMediaConnection();
  const [photo, setPhoto] = useState<Taken | null>(null);
  const status =
    camera?.error ??
    (camera?.streaming
      ? t("camera.on", { n: camera.viewers ?? 0 })
      : t("camera.off"));
  return (
    <Stack gap={3}>
      <VideoView entity={entity} />
      <Inline justify="between" gap={3} wrap>
        <Text role="meta">{status}</Text>
        {connection !== null && (
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              setPhoto({
                url: snapshotUrl(connection, entity.id),
                at: new Date(),
              })
            }
          >
            <CameraIcon aria-hidden />
            {t("camera.photo")}
          </Button>
        )}
      </Inline>
      <Text role="meta">{t("camera.private")}</Text>
      {photo && <TakenPhoto photo={photo} />}
    </Stack>
  );
}

function TakenPhoto({ photo }: { photo: Taken }) {
  const t = useT();
  const tag = intlTag(useLocale());
  const taken = t("camera.photoTaken", {
    time: photo.at.toLocaleTimeString(tag),
  });
  return (
    <Stack gap={2}>
      <Inline justify="between" gap={3}>
        <Text role="meta">{taken}</Text>
        <Button asChild variant="ghost" size="sm">
          <a
            href={photo.url}
            download={`camera-${photo.at.toISOString().slice(0, 19)}.jpg`}
          >
            <DownloadSimpleIcon aria-hidden />
            {t("camera.save")}
          </a>
        </Button>
      </Inline>
      <Photo src={photo.url} alt={taken} />
    </Stack>
  );
}
