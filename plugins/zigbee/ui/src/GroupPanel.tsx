import {
  ArrowsOutSimpleIcon,
  MinusCircleIcon,
  PlusIcon,
  QuestionIcon,
  TrashIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react";
import {
  Button,
  ConfirmDialog,
  DetailRouteContext,
  type Entity,
  IconButton,
  Switch,
  cn,
  stateOf,
  useEntity,
} from "@shelter/sdk";
import {
  type RefObject,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { isOffline, usePending, zigbee } from "./calls";
import { endpointOf, endpointWords, membersOf, modelLine } from "./groups";
import { type Translate, useT } from "./i18n";
import { KIND_ICON } from "./kinds";
import { MemberPicker } from "./MemberPicker";
import { type Change, type Membership, useMembership } from "./membership";
import { nameProblem, nameProblemWords } from "./names";
import { NameForm, RenameButton, useRenaming } from "./NameForm";
import { Sending, useOnText } from "./parts";
import { toneClass } from "./surfaces";
import type { GroupState, LightState, SwitchState } from "./types.gen";
import { KindTile } from "./DeviceIdentity";
import { ChangeMark, EndpointGlyph } from "./PickerParts";

export function GroupPanel({
  connection,
  group,
  devices,
  taken,
  blocked,
  arrived,
  onArrived,
  onDeleted,
}: {
  connection: string;
  group: Entity;
  devices: readonly Entity[];
  taken: ReadonlySet<string>;
  blocked: boolean;
  arrived: boolean;
  onArrived(): void;
  onDeleted(): void;
}) {
  const t = useT();
  const detail = useContext(DetailRouteContext);
  const state = stateOf<GroupState>(group);
  const membership = useMembership(connection, group.id, membersOf(group));
  const renaming = useRenaming();
  const [picking, setPicking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const on = state?.kind != null && state.on === true;

  useEffect(() => {
    if (!arrived) return;
    heading.current?.scrollIntoView({ block: "nearest" });
    heading.current?.focus();
    onArrived();
  }, [arrived, onArrived]);

  // As the hub has them, as the page's summary counts them.
  const count = membersOf(group).length;
  const facts = [
    state ? t("groups.id", { id: state.group_id }) : null,
    t(count === 1 ? "groups.membersOne" : "groups.members", { count }),
    state?.kind
      ? t(state.kind === "light" ? "groups.lights" : "groups.switches")
      : null,
  ].filter((fact) => fact !== null);

  return (
    <li className="flex min-w-0">
      <section
        aria-label={group.name}
        className="flex min-w-0 flex-1 flex-col rounded-xl border bg-card text-card-foreground"
      >
        <div className="flex min-w-0 items-start gap-3 p-4">
          <span
            aria-hidden
            className={cn(
              "flex size-10 shrink-0 items-center justify-center rounded-lg border transition-colors motion-reduce:transition-none",
              on ? "border-on/40 bg-on/15 text-on" : toneClass("muted"),
            )}
          >
            <GroupGlyph className="size-5" />
          </span>
          {renaming.editing ? (
            <NameForm
              label={t("groups.name")}
              name={group.name}
              check={(wanted) => {
                const problem = nameProblem(wanted, taken);
                return problem === null ? null : nameProblemWords(problem, t);
              }}
              rename={(wanted) =>
                zigbee.call(
                  connection,
                  "zigbee.rename_group",
                  { group: group.id, name: wanted },
                  { optimistic: { entityId: group.id, name: wanted } },
                )
              }
              onClose={renaming.stop}
            />
          ) : (
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <div className="flex min-w-0 items-center gap-1">
                <h2
                  ref={heading}
                  tabIndex={-1}
                  className="truncate text-base leading-tight font-medium outline-none"
                >
                  {group.name}
                </h2>
                <RenameButton
                  renaming={renaming}
                  label={t("groups.rename", { name: group.name })}
                  disabled={blocked}
                  className="-my-1.5 shrink-0"
                />
              </div>
              <GroupLine group={group} state={state} />
              <p className="text-xs text-muted-foreground tabular-nums">
                {facts.join(" · ")}
              </p>
            </div>
          )}
          {!renaming.editing && (
            <GroupSwitch group={group} state={state} blocked={blocked} />
          )}
        </div>
        <GroupMembers
          group={group}
          devices={devices}
          membership={membership}
          blocked={blocked}
          afterLast={addButton}
        />
        <div className="mt-auto flex flex-wrap items-center gap-2 border-t p-3">
          <Button
            ref={addButton}
            variant="outline"
            size="sm"
            disabled={blocked}
            onClick={() => setPicking(true)}
          >
            <PlusIcon aria-hidden />
            {t("groups.add")}
          </Button>
          <div className="ml-auto flex items-center gap-1">
            <IconButton
              icon={ArrowsOutSimpleIcon}
              label={t("groups.open", { name: group.name })}
              size="sm"
              onClick={() => detail.open({ entity: group.id, at: null })}
            />
            <IconButton
              icon={TrashIcon}
              label={t("groups.delete", { name: group.name })}
              size="sm"
              disabled={blocked}
              onClick={() => setDeleting(true)}
            />
          </div>
        </div>
        <MemberPicker
          connection={connection}
          blocked={blocked}
          group={group}
          membership={membership}
          open={picking}
          onOpenChange={setPicking}
        />
        <ConfirmDialog
          open={deleting}
          onOpenChange={setDeleting}
          title={t("groups.deleteTitle", { name: group.name })}
          description={deleteWords(state, count, t)}
          operations={zigbee}
          target={connection}
          op="zigbee.delete_group"
          args={{ group: group.id }}
          confirmText={t("groups.deleteConfirm")}
          destructive
          onDone={onDeleted}
        />
      </section>
    </li>
  );
}

const GroupGlyph = KIND_ICON["zigbee.group"];

function deleteWords(
  state: GroupState | null,
  count: number,
  t: Translate,
): string {
  const lost =
    count === 0
      ? t("groups.deleteEmpty")
      : t(count === 1 ? "groups.deleteMembersOne" : "groups.deleteMembers", {
          count,
        });
  return [
    state ? t("groups.deleteId", { id: state.group_id }) : null,
    lost,
    t("groups.deleteAfter"),
  ]
    .filter((line) => line !== null)
    .join(" ");
}

function GroupLine({
  group,
  state,
}: {
  group: Entity;
  state: GroupState | null;
}) {
  const t = useT();
  const onText = useOnText();
  if (!state) return null;
  if (state.kind === null)
    return <p className="text-sm text-muted-foreground">{t("groups.empty")}</p>;
  const words = [onText(isOffline(group) ? null : state.on)];
  if (state.kind === "light" && state.on) {
    if (state.brightness != null) words.push(`${state.brightness}%`);
    if (state.color_temp != null) words.push(`${state.color_temp} K`);
  }
  return <p className="text-sm">{words.join(" · ")}</p>;
}

function GroupSwitch({
  group,
  state,
  blocked,
}: {
  group: Entity;
  state: GroupState | null;
  blocked: boolean;
}) {
  const t = useT();
  const { pending, run } = usePending();
  if (!state || state.kind === null) return null;
  return (
    <div className="flex shrink-0 items-center gap-2 pt-0.5">
      {pending && <Sending />}
      <Switch
        checked={state.on === true}
        disabled={blocked || isOffline(group)}
        aria-label={t("groups.power", { name: group.name })}
        onCheckedChange={(on) =>
          run(
            zigbee.call(
              group.id,
              "zigbee.group.set",
              { on },
              {
                optimistic: { entityId: group.id, patch: { on } },
              },
            ),
          )
        }
      />
    </div>
  );
}

function GroupMembers({
  group,
  devices,
  membership,
  blocked,
  afterLast,
}: {
  group: Entity;
  devices: readonly Entity[];
  membership: Membership;
  blocked: boolean;
  afterLast: RefObject<HTMLButtonElement | null>;
}) {
  const t = useT();
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  // The member whose Remove the person pressed, and its place: once it goes, the focus moves
  // on to the member that takes its place, else the one before it, else the group's Add.
  const leaving = useRef<{ id: string; at: number } | null>(null);
  const byId = useMemo(
    () => new Map(devices.map((device) => [device.id, device])),
    [devices],
  );
  const { shown, changing, failed } = membership;
  useEffect(() => {
    const gone = leaving.current;
    if (gone === null) return;
    // A removal that failed leaves the member, and the focus, where they are.
    if (failed?.member === gone.id) leaving.current = null;
    if (shown.includes(gone.id)) return;
    leaving.current = null;
    if (document.activeElement !== document.body) return;
    const next = shown[gone.at] ?? shown[gone.at - 1];
    (next === undefined
      ? afterLast.current
      : buttons.current.get(next)
    )?.focus();
  });
  return (
    <div className="flex min-w-0 flex-col border-t">
      {shown.length === 0 ? (
        <p className="px-4 py-5 text-center text-sm text-muted-foreground">
          {t("groups.noMembers")}
        </p>
      ) : (
        <ul
          aria-label={t("groups.membersOf", { name: group.name })}
          className="flex min-w-0 flex-col divide-y"
        >
          {shown.map((id) => (
            <MemberRow
              key={id}
              id={id}
              group={group}
              devices={byId}
              change={changing.get(id) ?? null}
              blocked={blocked}
              buttonRef={(button) => {
                if (button) buttons.current.set(id, button);
                else buttons.current.delete(id);
              }}
              onRemove={() => {
                leaving.current = { id, at: shown.indexOf(id) };
                membership.remove(id);
              }}
            />
          ))}
        </ul>
      )}
      <p
        role="status"
        className={cn(
          "flex items-center gap-1.5 px-4 text-xs text-destructive",
          failed && "pb-3",
        )}
      >
        {failed && (
          <>
            <WarningCircleIcon aria-hidden className="size-4 shrink-0" />
            <FailedWords member={failed.member} change={failed.change} />
          </>
        )}
      </p>
    </div>
  );
}

function FailedWords({ member, change }: { member: string; change: Change }) {
  const t = useT();
  const name = useEntity(member)?.name ?? member;
  return (
    <span>
      {t(change === "add" ? "groups.notAdded" : "groups.notRemoved", { name })}
    </span>
  );
}

function MemberRow({
  id,
  group,
  devices,
  change,
  blocked,
  buttonRef,
  onRemove,
}: {
  id: string;
  group: Entity;
  devices: ReadonlyMap<string, Entity>;
  change: Change | null;
  blocked: boolean;
  buttonRef(button: HTMLButtonElement | null): void;
  onRemove(): void;
}) {
  const t = useT();
  const member = useEntity(id);
  const endpoint = member ? endpointOf(member, devices) : null;
  const device = endpoint?.device;
  const line = endpoint
    ? (endpointWords(endpoint, t) ?? modelLine(device, t))
    : t("group.missing");
  return (
    <li
      className={cn(
        "flex min-w-0 items-center gap-3 px-4 py-2.5 transition-opacity motion-reduce:transition-none",
        change === "remove" && "opacity-60",
      )}
    >
      {member ? (
        <EndpointGlyph entity={member} device={device} />
      ) : (
        <KindTile icon={QuestionIcon} size="sm" />
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <span
          className={cn(
            "truncate",
            member ? "text-sm font-medium" : "font-mono text-xs",
          )}
        >
          {device?.name ?? member?.name ?? id}
        </span>
        {line !== null && (
          <span className="truncate text-xs text-muted-foreground">{line}</span>
        )}
      </div>
      {member && <MemberState member={member} change={change} />}
      <IconButton
        ref={buttonRef}
        icon={MinusCircleIcon}
        label={t("groups.remove", {
          name: member?.name ?? id,
          group: group.name,
        })}
        size="sm"
        disabled={blocked}
        // While its change runs it keeps the focus, which a disabled button would drop.
        aria-disabled={change !== null || undefined}
        onClick={() => {
          if (change === null) onRemove();
        }}
      />
    </li>
  );
}

function MemberState({
  member,
  change,
}: {
  member: Entity;
  change: Change | null;
}) {
  const t = useT();
  const onText = useOnText();
  if (change !== null) return <ChangeMark change={change} />;
  if (isOffline(member))
    return (
      <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-warning">
        <span aria-hidden className="size-2 rounded-full bg-warning" />
        {t("device.unavailable")}
      </span>
    );
  const on = stateOf<LightState | SwitchState>(member)?.on;
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
      <span
        aria-hidden
        className={cn(
          "size-2 rounded-full",
          on ? "bg-on" : "bg-muted-foreground/40",
        )}
      />
      {onText(on)}
    </span>
  );
}
