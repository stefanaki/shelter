import {
  Badge,
  type CardSize,
  type Entity,
  Inline,
  List,
  ListRow,
  Section,
  Stack,
  Text,
  formatAgo,
  stateOf,
  useLocale,
} from "@shelter/sdk";
import {
  DeviceFacts,
  DeviceMarks,
  type Presence,
  isLowBattery,
  usePresence,
} from "./presence";
import { type MessageKey, type Translate, isMessageKey, useT } from "./i18n";
import type { RemoteState } from "./types.gen";

// Below this width the battery does not fit beside when the press came.
const BATTERY_FROM_W = 3;

export function RemoteCard({
  entity,
  size,
}: {
  entity: Entity;
  size: CardSize;
}) {
  const presence = usePresence(entity);
  return (
    <LastPress
      entity={entity}
      presence={presence}
      battery={size.w >= BATTERY_FROM_W}
      marks
    />
  );
}

export function RemoteDetail({ entity }: { entity: Entity }) {
  const t = useT();
  const presence = usePresence(entity);
  const v = stateOf<RemoteState>(entity);
  if (!v) return null;
  return (
    <Stack gap={6}>
      <LastPress
        entity={entity}
        presence={presence}
        battery={false}
        marks={false}
      />
      {v.actions.length > 0 && (
        <Section title={t("bindings.clusters")}>
          <List label={t("bindings.clusters")}>
            {v.actions.map((action) => (
              <ListRow
                key={action}
                title={actionName(action, t)}
                meta={<span className="font-mono">{action}</span>}
                actions={
                  v.last?.action === action && (
                    <Badge variant="secondary">{t("remote.lastBadge")}</Badge>
                  )
                }
              />
            ))}
          </List>
        </Section>
      )}
      <DeviceFacts presence={presence} />
    </Stack>
  );
}

function LastPress({
  entity,
  presence,
  battery,
  marks,
}: {
  entity: Entity;
  presence: Presence;
  battery: boolean;
  marks: boolean;
}) {
  const t = useT();
  const locale = useLocale();
  const v = stateOf<RemoteState>(entity);
  if (!v) return null;
  const { last } = v;
  const when = last == null ? null : formatAgo(last.at, locale, presence.now);
  const level = v.battery;
  const showBattery =
    battery && level != null && !(marks && isLowBattery(level));
  const meta = [
    presence.away ?? when,
    showBattery ? t("remote.battery", { percent: level }) : null,
  ]
    .filter((part) => part !== null)
    .join(" · ");
  return (
    <Inline justify="between" align="start" gap={2}>
      <Stack gap={1.5} className="min-w-0">
        {last == null ? (
          <Text role="value" className="text-muted-foreground">
            {t("remote.none")}
          </Text>
        ) : (
          // Keyed by its time, so a press of the same button comes in again.
          <Text
            key={last.at}
            role="hero"
            // A long action's name takes a second line rather than losing its end.
            className="line-clamp-2 origin-left leading-tight wrap-break-word motion-safe:animate-in motion-safe:fade-in-0 motion-safe:zoom-in-95 motion-safe:duration-300"
          >
            {actionName(last.action, t)}
          </Text>
        )}
        {meta !== "" && (
          <Text role="meta" truncate>
            {meta}
          </Text>
        )}
      </Stack>
      {marks && <DeviceMarks presence={presence} />}
    </Inline>
  );
}

const BUTTONS: Partial<Record<string, MessageKey>> = {
  on: "button.on",
  off: "button.off",
  up: "button.up",
  down: "button.down",
};
const GESTURES: Partial<Record<string, MessageKey>> = {
  press: "gesture.press",
  press_release: "gesture.press_release",
  hold: "gesture.hold",
  hold_release: "gesture.hold_release",
};
const SIDES: Partial<Record<string, MessageKey>> = {
  left: "side.left",
  right: "side.right",
  both: "side.both",
  center: "side.center",
};

function capitalised(words: string): string {
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function phraseOf(action: string, t: Translate): string | null {
  const key = `action.${action}`;
  return isMessageKey(key) ? t(key) : null;
}

function buttonGesture(action: string, t: Translate): string | null {
  const at = action.indexOf("_");
  if (at < 0) return null;
  const button = BUTTONS[action.slice(0, at)];
  const gesture = GESTURES[action.slice(at + 1)];
  if (button === undefined || gesture === undefined) return null;
  return capitalised(
    t("action.buttonGesture", { button: t(button), gesture: t(gesture) }),
  );
}

function withSide(action: string, t: Translate): string | null {
  const at = action.lastIndexOf("_");
  if (at < 0) return null;
  const phrase = phraseOf(action.slice(0, at), t);
  const side = SIDES[action.slice(at + 1)];
  if (phrase === null || side === undefined) return null;
  return t("action.withSide", { action: phrase, side: t(side) });
}

function wordByWord(action: string, t: Translate): string {
  const words = action
    .split("_")
    .filter((word) => word !== "")
    .map((word) => {
      const key = `word.${word}`;
      return isMessageKey(key) ? t(key) : word;
    })
    .join(" ");
  return capitalised(words);
}

function actionName(action: string, t: Translate): string {
  return (
    phraseOf(action, t) ??
    buttonGesture(action, t) ??
    withSide(action, t) ??
    wordByWord(action, t)
  );
}
