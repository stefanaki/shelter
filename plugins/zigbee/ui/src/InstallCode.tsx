import {
  CheckCircleIcon,
  KeyIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react";
import {
  Button,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  Spinner,
  Textarea,
} from "@shelter/sdk";
import { type FormEvent, type KeyboardEvent, useId, useState } from "react";
import { reasonOf, zigbee } from "./calls";
import { type MessageKey, useT } from "./i18n";
import { Notice, Panel, PanelHeader } from "./surfaces";

const PROBLEM: Record<CodeProblem, MessageKey> = {
  empty: "install.empty",
  format: "install.format",
  key: "install.key",
  long: "install.long",
};

type Sent =
  | { phase: "idle" }
  | { phase: "pending" }
  | { phase: "added"; address: string }
  | { phase: "failed"; reason: string };

export function InstallCode({
  connection,
  open,
  blocked,
  toOpen,
}: {
  connection: string;
  open: boolean;
  blocked: boolean;
  toOpen(): void;
}) {
  const t = useT();
  const titleId = useId();
  const inputId = useId();
  const hintId = useId();
  const errorId = useId();
  const [typed, setTyped] = useState("");
  // The check shows once the person leaves the field or sends it, then as they type.
  const [checked, setChecked] = useState(false);
  const [sent, setSent] = useState<Sent>({ phase: "idle" });
  const read = readInstallCode(typed);
  const pending = sent.phase === "pending";
  const problem = checked && !read.ok ? read.problem : null;

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    setChecked(true);
    if (!read.ok || pending || blocked) return;
    const { address } = read;
    setSent({ phase: "pending" });
    zigbee
      .call(
        connection,
        "zigbee.add_install_code",
        { code: read.code },
        { quiet: true },
      )
      .then(
        () => {
          setSent({ phase: "added", address });
          setTyped("");
          setChecked(false);
        },
        (err: unknown) => setSent({ phase: "failed", reason: reasonOf(err) }),
      );
  };
  // A code is one line: Enter sends it, as in an input.
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    )
      submit(event);
  };

  return (
    <Panel labelledBy={titleId}>
      <PanelHeader id={titleId} icon={KeyIcon} title={t("install.title")}>
        <p className="text-sm text-muted-foreground">{t("install.about")}</p>
      </PanelHeader>
      {sent.phase === "added" && (
        <Notice
          tone="success"
          icon={CheckCircleIcon}
          role="status"
          title={t("install.added", { address: sent.address })}
          action={
            open ? undefined : (
              <Button variant="outline" size="sm" onClick={toOpen}>
                {t("install.openNetwork")}
              </Button>
            )
          }
        >
          {t(open ? "install.addedOpen" : "install.addedNext")}
        </Notice>
      )}
      {sent.phase === "failed" && (
        <Notice
          tone="destructive"
          icon={WarningCircleIcon}
          role="status"
          title={t("install.failed")}
        >
          {sent.reason}
        </Notice>
      )}
      <form noValidate onSubmit={submit} className="flex flex-col gap-3">
        <Field data-invalid={problem !== null || undefined}>
          <FieldLabel htmlFor={inputId}>{t("install.label")}</FieldLabel>
          <Textarea
            id={inputId}
            value={typed}
            rows={2}
            readOnly={pending}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            placeholder={t("install.example", {
              code: "Z:0017880109ABCDEF$I:83FED3407A939723…",
            })}
            aria-invalid={problem !== null}
            aria-describedby={problem !== null ? errorId : hintId}
            className="min-h-0 resize-none font-mono text-sm break-all placeholder:font-sans"
            onChange={(event) => {
              setTyped(event.target.value);
              if (sent.phase !== "pending") setSent({ phase: "idle" });
            }}
            onBlur={() => setChecked(typed.trim() !== "")}
            onKeyDown={onKeyDown}
          />
          {problem !== null ? (
            <FieldError id={errorId}>{t(PROBLEM[problem])}</FieldError>
          ) : read.ok ? (
            <FieldDescription
              id={hintId}
              className="flex items-center gap-1.5 text-success"
            >
              <CheckCircleIcon aria-hidden className="size-4 shrink-0" />
              <span className="min-w-0 break-all">
                {t("install.reads", { address: read.address })}
              </span>
            </FieldDescription>
          ) : (
            <FieldDescription id={hintId}>{t("install.hint")}</FieldDescription>
          )}
        </Field>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Button
            type="submit"
            variant="outline"
            className="sm:self-start"
            disabled={pending || blocked}
            aria-busy={pending}
          >
            {pending ? (
              <Spinner aria-hidden className="motion-reduce:animate-none" />
            ) : (
              <KeyIcon aria-hidden />
            )}
            {t("install.add")}
          </Button>
          {blocked && (
            <p className="text-xs text-muted-foreground">
              {t("install.offline")}
            </p>
          )}
        </div>
      </form>
    </Panel>
  );
}

// As zigbee-herdsman reads an install code: the widely used QR code (`Z:<ieee>$I:<key>`),
// pipes (`<ieee>|<key>`, `|<ieee>|<key>|`), Aqara's, Hue's, and a printed code of 95 or 91
// characters, whose key is its last 36 or 32.
const FORMATS = [
  /Z:(?<ieee>[0-9A-Fa-f]{16})\$I:(?<key>[0-9A-Za-z]+)/,
  /^\|?(?<ieee>[0-9A-Fa-f]{16})\|(?<key>[0-9A-Za-z]+)\|?$/,
  // `[^\n]`, not `.`: Python's `.` takes a carriage return, JavaScript's does not.
  /^G\$M:[^\n]+\$A:(?<ieee>[0-9A-Fa-f]{16})\$I:(?<key>[0-9A-Za-z]+)$/,
  /^HUE:Z:(?<key>[0-9A-Za-z]+) M:(?<ieee>[0-9A-Fa-f]{16})/,
];
const PRINTED_KEYS = new Map([
  [95, 36],
  [91, 32],
]);
// A key of 6, 8, 12 or 16 bytes, each with its 2-byte CRC or without it, in hex.
const KEY_DIGITS = new Set([12, 16, 20, 24, 28, 32, 36]);
const HEX = /^[0-9A-Fa-f]+$/;
const LONGEST_CODE = 200;
const GROUP_MARKS = /[\s-]/g;

type CodeProblem = "empty" | "format" | "key" | "long";

type CodeCheck =
  | {
      ok: true;
      code: string;
      address: string;
    }
  | { ok: false; problem: CodeProblem };

export function readInstallCode(typed: string): CodeCheck {
  const asTyped = checkInstallCode(typed.trim());
  if (asTyped.ok) return asTyped;
  const compact = checkInstallCode(typed.replace(GROUP_MARKS, ""));
  if (compact.ok) return compact;
  // A code of marks alone is empty without them: it is still no format.
  if (asTyped.problem !== "format" || compact.problem === "empty")
    return asTyped;
  return compact;
}

export function checkInstallCode(code: string): CodeCheck {
  if (code === "") return { ok: false, problem: "empty" };
  if (Array.from(code).length > LONGEST_CODE)
    return { ok: false, problem: "long" };
  const found = partsOf(code);
  if (found === null) return { ok: false, problem: "format" };
  if (!KEY_DIGITS.has(found.key.length) || !HEX.test(found.key))
    return { ok: false, problem: "key" };
  return { ok: true, code, address: `0x${found.ieee.toLowerCase()}` };
}

function partsOf(code: string): { ieee: string; key: string } | null {
  for (const format of FORMATS) {
    const groups = format.exec(code)?.groups;
    if (groups?.ieee !== undefined && groups.key !== undefined)
      return { ieee: groups.ieee, key: groups.key };
  }
  // Counted in characters, as the hub counts them.
  const characters = Array.from(code);
  const keyLength = PRINTED_KEYS.get(characters.length);
  if (keyLength === undefined) return null;
  const keyStart = characters.length - keyLength;
  const ieee = characters.slice(keyStart - 19, keyStart - 3).join("");
  if (!HEX.test(ieee)) return null;
  return { ieee, key: characters.slice(keyStart).join("") };
}
