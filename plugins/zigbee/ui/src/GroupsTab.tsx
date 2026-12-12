import {
  CirclesFourIcon,
  PlusIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react";
import {
  Button,
  EmptyState,
  type Entity,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  Input,
  ResponsiveDialog,
  Skeleton,
  Spinner,
} from "@shelter/sdk";
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { useNameCollator } from "./fleet";
import { GroupPanel } from "./GroupPanel";
import { byName, membersOf, useConnectionGroups } from "./groups";
import { type MessageKey, useT } from "./i18n";
import {
  type IdProblem,
  MAX_GROUP_ID,
  MIN_GROUP_ID,
  groupIdsTaken,
  nameProblem,
  nameProblemWords,
  namesTaken,
  nextGroupId,
  readGroupId,
} from "./names";
import { useConnectionDevices } from "./pairing";
import type { Read } from "./readings";
import { TabBar } from "./parts";
import type { Status } from "./types.gen";
import { reasonOf, zigbee } from "./calls";
import { Notice } from "./surfaces";

export function GroupsTab({
  connection,
  status,
  tabs,
}: {
  connection: string;
  status: Read<Status>;
  tabs: ReactNode;
}) {
  const t = useT();
  const found = useConnectionGroups(connection);
  const devices = useConnectionDevices(connection);
  const [creating, setCreating] = useState(false);
  // The group just created, which takes the focus once the hub lists it.
  const [arriving, setArriving] = useState<string | null>(null);
  // Groups deleted here: gone at once, before the hub's next list.
  const [deleted, setDeleted] = useState<ReadonlySet<string>>(() => new Set());
  const newButton = useRef<HTMLButtonElement>(null);
  // After a removal, the focus goes to New group, wherever it shows then.
  const [toNew, setToNew] = useState(false);
  useEffect(() => {
    if (!toNew) return;
    newButton.current?.focus();
    setToNew(false);
  }, [toNew]);
  // An ID the hub no longer lists may come back as a new group.
  useEffect(() => {
    setDeleted((now) => {
      const kept = [...now].filter((id) => found.some((g) => g.id === id));
      return kept.length === now.size ? now : new Set(kept);
    });
  }, [found]);
  const collator = useNameCollator();
  const groups = useMemo(() => {
    return found
      .filter((group) => !deleted.has(group.id))
      .sort(byName(collator));
  }, [found, deleted, collator]);
  const offline = status.data?.online === false;
  const coordinator = status.data?.coordinator ?? null;
  const taken = useMemo(
    () => namesTaken(found, devices, coordinator),
    [found, devices, coordinator],
  );
  const memberCount = groups.reduce(
    (sum, group) => sum + membersOf(group).length,
    0,
  );

  let list: ReactNode;
  if (groups.length === 0)
    // With no group and no status, the error says it all.
    list = status.loading ? (
      <Loading />
    ) : status.data === null ? null : (
      <EmptyState
        icon={CirclesFourIcon}
        title={t("groups.none")}
        description={t("groups.noneHint")}
        action={
          <Button
            ref={newButton}
            disabled={offline}
            onClick={() => setCreating(true)}
          >
            <PlusIcon aria-hidden />
            {t("groups.new")}
          </Button>
        }
      />
    );
  else
    list = (
      <ul
        aria-label={t("groups.list")}
        className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3"
      >
        {groups.map((group) => (
          <GroupPanel
            key={group.id}
            connection={connection}
            group={group}
            devices={devices}
            taken={taken}
            blocked={offline}
            arrived={arriving === group.id}
            onArrived={() => setArriving(null)}
            onDeleted={() => {
              setDeleted((now) => new Set(now).add(group.id));
              setToNew(true);
            }}
          />
        ))}
      </ul>
    );

  return (
    <>
      <TabBar tabs={tabs}>
        {groups.length > 0 && (
          <>
            <p className="text-sm text-muted-foreground tabular-nums">
              {[
                t(groups.length === 1 ? "groups.countOne" : "groups.count", {
                  count: groups.length,
                }),
                t(memberCount === 1 ? "groups.membersOne" : "groups.members", {
                  count: memberCount,
                }),
              ].join(" · ")}
            </p>
            <Button
              ref={newButton}
              disabled={offline}
              onClick={() => setCreating(true)}
            >
              <PlusIcon aria-hidden />
              {t("groups.new")}
            </Button>
          </>
        )}
      </TabBar>
      {list}
      <NewGroup
        connection={connection}
        open={creating}
        onOpenChange={setCreating}
        groups={found}
        taken={taken}
        onCreated={setArriving}
      />
    </>
  );
}

function Loading() {
  const t = useT();
  return (
    <div
      role="status"
      aria-label={t("groups.loading")}
      className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3"
    >
      {Array.from({ length: 2 }, (_, i) => (
        <Skeleton key={i} className="h-64 w-full rounded-xl" />
      ))}
    </div>
  );
}

const ID_PROBLEM: Record<IdProblem, MessageKey> = {
  format: "groups.idFormat",
  range: "groups.idRange",
  taken: "groups.idTaken",
};

function NewGroup({
  connection,
  open,
  onOpenChange,
  groups,
  taken,
  onCreated,
}: {
  connection: string;
  open: boolean;
  onOpenChange(open: boolean): void;
  groups: readonly Entity[];
  taken: ReadonlySet<string>;
  onCreated(group: string): void;
}) {
  const t = useT();
  const formId = useId();
  const [name, setName] = useState("");
  const [id, setId] = useState("");
  // A field says what is wrong once the person has left it, or tried to create.
  const [left, setLeft] = useState({ name: false, id: false });
  const [sending, setSending] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const nameInput = useRef<HTMLInputElement>(null);

  const idsTaken = groupIdsTaken(groups);
  const wanted = name.trim();
  const problem = nameProblem(wanted, taken);
  const readId = readGroupId(id, idsTaken);
  const nameError =
    left.name && problem !== null ? nameProblemWords(problem, t) : null;
  const idError =
    left.id && !readId.ok
      ? t(ID_PROBLEM[readId.problem], { min: MIN_GROUP_ID, max: MAX_GROUP_ID })
      : null;

  const reset = () => {
    setName("");
    setId("");
    setLeft({ name: false, id: false });
    setRefused(null);
  };
  const close = (next: boolean) => {
    if (sending) return;
    onOpenChange(next);
    if (!next) reset();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setLeft({ name: true, id: true });
    if (problem !== null || !readId.ok || sending) return;
    setSending(true);
    setRefused(null);
    zigbee
      .call(
        connection,
        "zigbee.create_group",
        readId.id === null
          ? { name: wanted }
          : { name: wanted, group_id: readId.id },
        { quiet: true },
      )
      .then(
        (created) => {
          setSending(false);
          onOpenChange(false);
          reset();
          onCreated(created.group);
        },
        (err: unknown) => {
          setSending(false);
          setRefused(reasonOf(err));
        },
      );
  };

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={close}
      title={t("groups.new")}
      description={t("groups.newHint")}
      initialFocus={nameInput}
      footer={
        <>
          <Button
            variant="outline"
            disabled={sending}
            onClick={() => close(false)}
          >
            {t("firmware.unschedule")}
          </Button>
          <Button
            type="submit"
            form={formId}
            disabled={sending}
            aria-busy={sending}
          >
            {sending && (
              <Spinner aria-hidden className="motion-reduce:animate-none" />
            )}
            {t("groups.create")}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={submit}
        noValidate
        className="flex flex-col gap-5"
      >
        <Field data-invalid={nameError !== null}>
          <FieldLabel htmlFor={`${formId}-name`}>{t("groups.name")}</FieldLabel>
          <Input
            id={`${formId}-name`}
            ref={nameInput}
            value={name}
            autoComplete="off"
            readOnly={sending}
            aria-invalid={nameError !== null}
            aria-describedby={`${formId}-name-line`}
            onChange={(event) => setName(event.target.value)}
            onBlur={() => setLeft((now) => ({ ...now, name: true }))}
          />
          {nameError === null ? (
            <FieldDescription id={`${formId}-name-line`}>
              {t("groups.nameHint")}
            </FieldDescription>
          ) : (
            <FieldError id={`${formId}-name-line`}>{nameError}</FieldError>
          )}
        </Field>
        <Field data-invalid={idError !== null}>
          <FieldLabel htmlFor={`${formId}-id`}>
            {t("groups.idLabel")}
          </FieldLabel>
          <Input
            id={`${formId}-id`}
            value={id}
            inputMode="numeric"
            autoComplete="off"
            placeholder={t("groups.idNext", { id: nextGroupId(idsTaken) })}
            readOnly={sending}
            aria-invalid={idError !== null}
            aria-describedby={`${formId}-id-line`}
            className="tabular-nums sm:max-w-48"
            onChange={(event) => setId(event.target.value)}
            onBlur={() => setLeft((now) => ({ ...now, id: true }))}
          />
          {idError === null ? (
            <FieldDescription id={`${formId}-id-line`}>
              {t("groups.idHint", { min: MIN_GROUP_ID, max: MAX_GROUP_ID })}
            </FieldDescription>
          ) : (
            <FieldError id={`${formId}-id-line`}>{idError}</FieldError>
          )}
        </Field>
        {refused !== null && (
          <Notice
            tone="destructive"
            icon={WarningCircleIcon}
            role="status"
            title={t("groups.notCreated")}
          >
            {refused}
          </Notice>
        )}
      </form>
    </ResponsiveDialog>
  );
}
