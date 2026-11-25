// The TV's card: what is on and the power switch; volume and mute while it is on; from the
// tallest size, the arrows and OK.
import { DPad } from "@shelter/media";
import {
  IconButton,
  Inline,
  Stack,
  Switch,
  Text,
  type CardSize,
  type Entity,
} from "@shelter/sdk";
import {
  MinusIcon,
  PlusIcon,
  SpeakerHighIcon,
  SpeakerXIcon,
} from "@phosphor-icons/react";
import { useT } from "./i18n";
import { showing, useArrowKeys, useTv } from "./tv";

/** From this height a card has room for the arrows. */
const PAD_FROM = 4;

export function TvCard({ entity, size }: { entity: Entity; size: CardSize }) {
  const t = useT();
  const tv = useTv(entity);
  const keys = useArrowKeys();
  const { v, offline } = tv;
  if (!v) return null;
  const sound = v.muted
    ? t("tv.muted")
    : v.volume != null
      ? t("tv.volume", { volume: v.volume })
      : null;
  const hasVolume = v.volume != null;
  const hasMute = v.muted != null;

  return (
    <Stack gap={3}>
      <Inline justify="between" gap={3}>
        <Stack gap={0}>
          <Text role="value" truncate>
            {v.on ? (showing(v) ?? t("tv.on")) : t("tv.off")}
          </Text>
          {v.on && sound && (
            <Text role="meta" truncate>
              {sound}
            </Text>
          )}
        </Stack>
        <Switch
          checked={v.on}
          disabled={offline}
          aria-label={t("tv.power")}
          onCheckedChange={tv.power}
        />
      </Inline>
      {v.on && (hasVolume || hasMute) && (
        <Inline gap={1}>
          {hasVolume && (
            <>
              <IconButton
                icon={MinusIcon}
                label={t("tv.volumeDown")}
                repeat
                disabled={offline}
                onClick={() => tv.step(false)}
              />
              <IconButton
                icon={PlusIcon}
                label={t("tv.volumeUp")}
                repeat
                disabled={offline}
                onClick={() => tv.step(true)}
              />
            </>
          )}
          {hasMute && (
            <IconButton
              icon={v.muted ? SpeakerXIcon : SpeakerHighIcon}
              label={t("tv.mute")}
              pressed={!!v.muted}
              disabled={offline}
              onClick={tv.mute}
            />
          )}
        </Inline>
      )}
      {v.on && size.h >= PAD_FROM && (
        <Inline justify="center">
          <DPad
            label={t("tv.arrows")}
            keys={keys}
            disabled={offline}
            onPress={tv.press}
          />
        </Inline>
      )}
    </Stack>
  );
}
