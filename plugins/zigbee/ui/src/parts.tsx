import {
  Choices,
  IconButton,
  type IconType,
  Inline,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  ListRow,
  Spinner,
  Stack,
  Switch,
  Text,
  cn,
  useDialogEscape,
} from "@shelter/sdk";
import {
  CheckCircleIcon,
  MagnifyingGlassIcon,
  WarningCircleIcon,
  XIcon,
} from "@phosphor-icons/react";
import { type ReactNode, type Ref, useId } from "react";
import type { Outcome } from "./calls";
import { type Translate, isMessageKey, useT } from "./i18n";
import { type Tone, toneClass } from "./surfaces";

export function PowerRow({
  value,
  meta,
  hero = false,
  marks,
  on,
  pending,
  disabled,
  onChange,
}: {
  value: ReactNode;
  meta?: ReactNode;
  hero?: boolean;
  marks?: ReactNode;
  on: boolean | null | undefined;
  pending: boolean;
  disabled: boolean;
  onChange(on: boolean): void;
}) {
  const t = useT();
  return (
    <Inline justify="between" gap={3}>
      <StateText
        value={value}
        meta={meta}
        hero={hero}
        pending={pending}
        marks={marks}
      />
      <Switch
        checked={on === true}
        disabled={disabled}
        aria-label={t("state.power")}
        onCheckedChange={onChange}
      />
    </Inline>
  );
}

export function StateText({
  value,
  meta,
  hero,
  pending,
  marks,
}: {
  value: ReactNode;
  meta?: ReactNode;
  hero: boolean;
  pending: boolean;
  marks?: ReactNode;
}) {
  return (
    <Stack gap={hero ? 1 : 0} className="min-w-0">
      <Text role={hero ? "hero" : "value"} truncate>
        {value}
      </Text>
      <StateLine
        line={
          meta != null ? (
            <Text role="meta" truncate>
              {meta}
            </Text>
          ) : null
        }
        pending={pending}
        marks={marks}
      />
    </Stack>
  );
}

export function StateLine({
  line,
  pending,
  marks,
  marksAtEnd = false,
}: {
  line: ReactNode;
  pending: boolean;
  marks?: ReactNode;
  marksAtEnd?: boolean;
}) {
  return (
    <Inline
      justify={marksAtEnd ? "between" : "start"}
      gap={2}
      className="min-w-0"
    >
      {(line !== null || pending) && (
        <Inline gap={1.5} className="min-w-0">
          {line}
          {pending && <Sending />}
        </Inline>
      )}
      {marks}
    </Inline>
  );
}

export function Pills({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode[];
}) {
  if (children.length === 0) return null;
  return (
    <ul aria-label={label} className={cn("flex flex-wrap gap-1.5", className)}>
      {children}
    </ul>
  );
}

export function Pill({
  icon: Glyph,
  tone = "muted",
  label,
  children,
}: {
  icon: IconType;
  tone?: Tone;
  label?: string;
  children?: ReactNode;
}) {
  return (
    <li
      className={cn(
        "inline-flex min-w-0 items-center rounded-full border px-2 py-0.5 text-xs tabular-nums",
        toneClass(tone),
      )}
    >
      <span
        role={label === undefined ? undefined : "img"}
        aria-label={label}
        title={label}
        className="inline-flex min-w-0 items-center gap-1"
      >
        <Glyph aria-hidden className="size-3.5 shrink-0" />
        {children != null && <span className="truncate">{children}</span>}
      </span>
    </li>
  );
}

export function Sending() {
  const t = useT();
  return (
    <Spinner
      aria-label={t("state.sending")}
      className="size-3 text-muted-foreground motion-reduce:animate-none"
    />
  );
}

export function FactRow({
  label,
  value,
  mono = false,
  action,
}: {
  label: string;
  value: string;
  mono?: boolean;
  action?: ReactNode;
}) {
  return (
    <ListRow
      title={label}
      actions={
        <>
          <span
            title={value}
            className={cn(
              "max-w-48 truncate text-sm text-muted-foreground sm:max-w-72",
              mono && "font-mono text-xs",
            )}
          >
            {value}
          </span>
          {action}
        </>
      }
    />
  );
}

export function OutcomeNote({
  outcome,
  pending,
  done,
  failed,
}: {
  outcome: Outcome;
  pending: string;
  done: string;
  failed: string;
}) {
  return (
    <span role="status" className="flex items-center gap-1 text-xs">
      {outcome === "pending" && (
        <>
          <Spinner
            aria-hidden
            className="size-3 text-muted-foreground motion-reduce:animate-none"
          />
          <span className="text-muted-foreground">{pending}</span>
        </>
      )}
      {outcome === "done" && (
        <>
          <CheckCircleIcon aria-hidden className="size-3.5 text-success" />
          <span className="text-muted-foreground">{done}</span>
        </>
      )}
      {outcome === "failed" && (
        <>
          <WarningCircleIcon
            aria-hidden
            className="size-3.5 text-destructive"
          />
          <span className="text-destructive">{failed}</span>
        </>
      )}
    </span>
  );
}

export function useOnText(): (on: boolean | null | undefined) => string {
  const t = useT();
  return (on) =>
    on == null ? t("state.unknown") : on ? t("state.on") : t("state.off");
}

export function choiceName(
  prefix: string,
  value: string,
  t: Translate,
): string {
  const key = `${prefix}.${value}`;
  if (isMessageKey(key)) return t(key);
  return readable(value);
}

export function readable(word: string): string {
  const words = word.replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function useChoiceName(prefix: string): (value: string) => string {
  const t = useT();
  return (value) => choiceName(prefix, value, t);
}

export function clock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const rest = String(whole % 60).padStart(2, "0");
  return `${Math.floor(whole / 60)}:${rest}`;
}

export function ChoiceRow({
  label,
  prefix,
  values,
  selected,
  disabled,
  onSelect,
}: {
  label: string;
  prefix: string;
  values: readonly string[];
  selected: string | null;
  disabled: boolean;
  onSelect(value: string): void;
}) {
  const t = useT();
  const id = useId();
  return (
    <Stack gap={1.5}>
      <RowLabel id={id}>{label}</RowLabel>
      <Choices
        label={label}
        labelledBy={id}
        choices={values.map((value) => ({
          id: value,
          label: choiceName(prefix, value, t),
        }))}
        selected={selected}
        disabled={disabled}
        onSelect={onSelect}
      />
    </Stack>
  );
}

export function RowLabel({
  id,
  children,
}: {
  id: string;
  children: ReactNode;
}) {
  return (
    <Text role="meta" as="span">
      <span id={id}>{children}</span>
    </Text>
  );
}

export function SearchField({
  label,
  hint,
  value,
  onChange,
  inputRef,
}: {
  label: string;
  hint: string;
  value: string;
  onChange(value: string): void;
  inputRef?: Ref<HTMLInputElement>;
}) {
  const t = useT();
  useDialogEscape(value === "" ? null : () => onChange(""));
  return (
    <InputGroup className="min-w-0 flex-1">
      <InputGroupAddon>
        <MagnifyingGlassIcon aria-hidden />
      </InputGroupAddon>
      <InputGroupInput
        ref={inputRef}
        type="search"
        // Its own clear button is the one: the browser's would be a second.
        className="[&::-webkit-search-cancel-button]:hidden"
        aria-label={label}
        placeholder={hint}
        autoComplete="off"
        spellCheck={false}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape" && value !== "") {
            event.preventDefault();
            onChange("");
          }
        }}
      />
      {value !== "" && (
        <InputGroupAddon align="inline-end">
          <IconButton
            icon={XIcon}
            label={t("search.clear")}
            size="sm"
            className="-mr-1.5 size-7"
            onClick={() => onChange("")}
          />
        </InputGroupAddon>
      )}
    </InputGroup>
  );
}

export function TabBar({
  tabs,
  children,
}: {
  tabs: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-3 md:flex-row md:items-center md:gap-4">
      <div className="md:shrink-0">{tabs}</div>
      {children ? (
        <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-3">
          {children}
        </div>
      ) : null}
    </div>
  );
}
