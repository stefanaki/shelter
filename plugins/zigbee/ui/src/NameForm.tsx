import { PencilSimpleIcon, XIcon } from "@phosphor-icons/react";
import {
  Button,
  IconButton,
  Input,
  Spinner,
  Stack,
  useDialogEscape,
  useEntity,
} from "@shelter/sdk";
import {
  type FormEvent,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { useOutcome, zigbee } from "./calls";
import { useT } from "./i18n";
import { useConnectionGroups } from "./groups";
import { nameProblem, nameProblemWords, namesTaken } from "./names";
import { useConnectionDevices } from "./pairing";
import { FactRow } from "./parts";
import { useCoordinator } from "./RestartCard";

export function NameForm({
  label,
  name,
  check,
  rename,
  onClose,
}: {
  label: string;
  name: string;
  check(wanted: string): string | null;
  rename(wanted: string): Promise<unknown>;
  onClose(): void;
}) {
  const t = useT();
  const [draft, setDraft] = useState(name);
  const { outcome, run, reset } = useOutcome();
  const inputId = useId();
  const errorId = useId();
  const saving = outcome === "pending";
  const cancel = () => {
    if (!saving) onClose();
  };
  useDialogEscape(cancel);

  const wanted = draft.trim();
  const problem = wanted === name ? null : check(wanted);
  const error = problem ?? (outcome === "failed" ? t("rename.failed") : null);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (problem !== null || saving) return;
    if (wanted === name) {
      onClose();
      return;
    }
    run(rename(wanted), onClose);
  };
  return (
    <form onSubmit={submit} noValidate className="min-w-0 flex-1">
      <Stack gap={1.5}>
        <label htmlFor={inputId} className="text-sm font-medium">
          {label}
        </label>
        <div className="flex min-w-0 items-center gap-2">
          <Input
            id={inputId}
            value={draft}
            autoFocus
            readOnly={saving}
            aria-invalid={error !== null}
            aria-describedby={error === null ? undefined : errorId}
            className="min-w-0 flex-1"
            onChange={(event) => {
              setDraft(event.target.value);
              if (outcome === "failed") reset();
            }}
            onKeyDown={(event) => {
              // A page has no dialog to take Escape: the field takes it itself.
              if (event.key !== "Escape") return;
              event.preventDefault();
              cancel();
            }}
          />
          <Button type="submit" size="sm" disabled={saving} aria-busy={saving}>
            {saving && (
              <Spinner aria-hidden className="motion-reduce:animate-none" />
            )}
            {t("rename.save")}
          </Button>
          <IconButton
            type="button"
            icon={XIcon}
            label={t("firmware.unschedule")}
            variant="ghost"
            size="sm"
            disabled={saving}
            onClick={onClose}
          />
        </div>
        {error !== null && (
          <p id={errorId} role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
      </Stack>
    </form>
  );
}

export function useRenaming(): {
  editing: boolean;
  start(): void;
  stop(): void;
  button: RefObject<HTMLButtonElement | null>;
} {
  const [editing, setEditing] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  useEffect(() => {
    if (!editing && wasEditing.current) button.current?.focus();
    wasEditing.current = editing;
  }, [editing]);
  return {
    editing,
    start: () => setEditing(true),
    stop: () => setEditing(false),
    button,
  };
}

export function RenameButton({
  renaming,
  label,
  disabled = false,
  className,
}: {
  renaming: ReturnType<typeof useRenaming>;
  label: string;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <IconButton
      ref={renaming.button}
      icon={PencilSimpleIcon}
      label={label}
      variant="ghost"
      size="sm"
      disabled={disabled}
      className={className}
      onClick={renaming.start}
    />
  );
}

type CoordinatorFrom =
  { from: "page"; address: string | null } | { from: "rename" };

export function NameRow({
  id,
  name,
  owner,
  coordinator,
}: {
  id: string;
  name: string;
  owner: boolean;
  coordinator: CoordinatorFrom;
}) {
  const t = useT();
  const renaming = useRenaming();
  const connection = useEntity(id)?.connection ?? "";

  if (!renaming.editing)
    return (
      <FactRow
        label={t("rename.name")}
        value={name}
        action={
          owner && (
            <RenameButton
              renaming={renaming}
              label={t("rename.rename")}
              // Its row keeps the height of a row without one.
              className="-my-1.5"
            />
          )
        }
      />
    );

  return (
    <li className="p-3">
      {coordinator.from === "rename" ? (
        <ReadingDeviceNameForm
          id={id}
          name={name}
          connection={connection}
          onClose={renaming.stop}
        />
      ) : (
        <DeviceNameForm
          id={id}
          name={name}
          connection={connection}
          coordinator={coordinator.address}
          onClose={renaming.stop}
        />
      )}
    </li>
  );
}

function ReadingDeviceNameForm(props: {
  id: string;
  name: string;
  connection: string;
  onClose(): void;
}) {
  const coordinator = useCoordinator(props.connection);
  return <DeviceNameForm {...props} coordinator={coordinator} />;
}

function DeviceNameForm({
  id,
  name,
  connection,
  coordinator,
  onClose,
}: {
  id: string;
  name: string;
  connection: string;
  coordinator: string | null;
  onClose(): void;
}) {
  const t = useT();
  const groups = useConnectionGroups(connection);
  const devices = useConnectionDevices(connection);
  return (
    <NameForm
      label={t("rename.name")}
      name={name}
      check={(wanted) => {
        const taken = namesTaken(groups, devices, coordinator);
        const problem = nameProblem(wanted, taken);
        return problem === null ? null : nameProblemWords(problem, t);
      }}
      rename={(wanted) =>
        zigbee.call(
          id,
          "zigbee.device.rename",
          { name: wanted },
          { optimistic: { entityId: id, name: wanted } },
        )
      }
      onClose={onClose}
    />
  );
}
