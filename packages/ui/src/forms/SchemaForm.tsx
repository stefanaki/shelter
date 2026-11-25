// A form drawn from the hub's form spec (docs/ui.md §8.5, U12): a connection's settings, an
// operation's arguments. react-hook-form holds the drafts; zod turns them into JSON.
import { WarningIcon } from "@phosphor-icons/react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useForm } from "react-hook-form";
import { z } from "zod";
import type { FormSpec, IssueOut, JsonValue, Slot } from "../wire.gen";
import { Icon } from "../components/shelter/Icon";
import { ErrorState } from "../components/shelter/states";
import { Button } from "../components/ui/button";
import { Form } from "../components/ui/form";
import { CallFailed } from "../errors";
import { useSdkT } from "../i18n";
import {
  FormsProvider,
  RevealProvider,
  ScreensProvider,
  type Reveal,
  type Screen,
  type Screens,
} from "./context";
import {
  isRecord,
  type Drafts,
  type KindContext,
  type Scope,
  type SlotDraft,
} from "./draft";
import { useFormHost, type FormView } from "./FormDialog";
import { place } from "./issues";
import { useScreenTitle } from "./kinds/items";
import { keyRow } from "./kinds/map";
import { HELD } from "./kinds/secret";
import { isUnion, variantsTo } from "./kinds/shape";
import { Fields, firstError, type Wrong } from "./layout";
import { KINDS } from "./registry";
import { zodResolver } from "./resolver";
import { ScreenBody, ScreenHead, screensTo } from "./screens";
import {
  fill,
  keyOf,
  objectDrafts,
  objectSchema,
  rootSlots,
  staleKeys,
  WHOLE,
  type Stored,
  type Values,
} from "./slot";
import { draftValues, locOf, SuggestProvider, type Suggest } from "./suggest";

const NOTHING: Stored = {};
const NONE: readonly string[] = [];
const CLEAN: readonly IssueOut[] = [];
const TOP: Scope = { path: "", ancestors: [], inherited: false };
const FIRST: readonly Screen[] = [];

interface SchemaFormProps {
  form: FormSpec;
  /** The stored values. A key left out is unset: it shows its default and is not sent. */
  stored?: Stored;
  /** The secrets the hub holds, whose values it never sends: each is kept until replaced or
   * cleared. */
  secretsSet?: readonly string[];
  /** The hub's issues to show as the form opens: a save it refused elsewhere (a step of an
   * automation). Read once: a new set needs a new `key`. */
  issues?: readonly IssueOut[];
  submitLabel?: string;
  /** Gets the values to send: the set ones, without stale keys. The form stays as it is while
   * the returned promise runs. When it rejects, the form shows why: a `CallFailed`'s issues on
   * their fields, and the rest, or the error's message, in its alert. */
  onSubmit(values: Values): unknown;
  onCancel?(): void;
  /** Asks the hub for a text field's suggestions (`connections.suggest`); without it, such a
   * field is a plain input. */
  suggest?: Suggest;
  /** The caller's own inputs, above the form's (a plugin's choice, an id). */
  children?: ReactNode;
}

function rootSchema(
  form: FormSpec,
  slots: readonly Slot[],
  ctx: KindContext,
): z.ZodType<Values, Drafts> {
  const fields = objectSchema(slots, ctx);
  if (form.root.kind === "object") return fields;
  return fields.transform((values, zctx) => {
    const whole = values[WHOLE];
    if (isRecord(whole)) return whole;
    zctx.addIssue({
      code: "custom",
      message: ctx.t("form.jsonObject"),
      path: [keyOf(WHOLE), "draft"],
    });
    return z.NEVER;
  });
}

const present = (stored: Stored): Values =>
  Object.fromEntries(
    Object.entries(stored).filter(
      (e): e is [string, JsonValue] => e[1] !== undefined,
    ),
  );

/** The drafts of the root's slots; a secret the hub holds is kept. */
function rootDrafts(
  form: FormSpec,
  slots: readonly Slot[],
  stored: Stored,
  secretsSet: readonly string[],
  ctx: KindContext,
): Drafts {
  if (form.root.kind !== "object")
    return objectDrafts(slots, { [WHOLE]: present(stored) }, ctx);
  const drafts = objectDrafts(slots, stored, ctx);
  for (const slot of slots) {
    if (
      slot.node.kind === "secret" &&
      secretsSet.includes(slot.name) &&
      stored[slot.name] === undefined
    ) {
      drafts[keyOf(slot.name)] = { state: "value", draft: HELD, json: null };
    }
  }
  return drafts;
}

export function SchemaForm({
  form,
  stored = NOTHING,
  secretsSet = NONE,
  issues = CLEAN,
  submitLabel,
  onSubmit,
  onCancel,
  suggest,
  children,
}: SchemaFormProps) {
  const t = useSdkT();
  const ctx = useMemo<KindContext>(
    () => ({ kinds: KINDS, t, defs: form.defs }),
    [t, form.defs],
  );
  const slots = useMemo(() => rootSlots(form), [form]);
  const initial = useMemo(
    () => rootDrafts(form, slots, stored, secretsSet, ctx),
    [form, slots, stored, secretsSet, ctx],
  );
  const resolver = useMemo(
    () => zodResolver(rootSchema(form, slots, ctx)),
    [form, slots, ctx],
  );
  const methods = useForm<Drafts, unknown, Values>({
    defaultValues: initial,
    resolver,
  });
  const stale =
    form.root.kind === "object" ? staleKeys(form.root, stored, form.defs) : [];
  const [alert, setAlert] = useState<readonly string[]>([]);
  const focused = useRef(0);
  const [hub] = useState(() => new Map<string, string>());
  const [reveal, setReveal] = useState<Reveal>({
    count: 0,
    target: null,
    focused,
    hub,
  });
  const { getFieldState, getValues, setError, setValue } = methods;
  const host = useFormHost();
  const formId = useId();
  const [stack, setStack] = useState(FIRST);
  const [opened, setOpened] = useState(0);
  const headFocused = useRef(0);
  const closed = useRef<string | null>(null);
  const keys = useRef(0);
  const look = useCallback(
    (path: string) => getValues(path) as SlotDraft | undefined,
    [getValues],
  );
  const ask = useMemo(
    () =>
      suggest
        ? (path: string) =>
            suggest(
              locOf(form, path, look),
              draftValues(slots, getValues(), ctx),
            )
        : null,
    [suggest, form, look, slots, getValues, ctx],
  );

  /** Shows these screens, each with its fields drafted (a ref's level drafts when it opens). */
  const enter = useCallback(
    (next: readonly Screen[]) => {
      for (const screen of next) {
        // A slot's draft is typed as any slot's; this one is an object's.
        const at = `${screen.path}.draft` as `${string}.draft`;
        const drafts = getValues(at) as unknown as Drafts;
        if (screen.node.fields.some((slot) => !drafts[keyOf(slot.name)]))
          setValue(
            at,
            fill(
              screen.node.fields,
              drafts,
              ctx,
            ) as unknown as SlotDraft["draft"],
          );
      }
      setStack(
        next.map((screen) =>
          screen.key === undefined
            ? { ...screen, key: ++keys.current }
            : screen,
        ),
      );
    },
    [getValues, setValue, ctx],
  );
  const back = useCallback(() => {
    closed.current = stack.at(-1)?.path ?? null;
    setStack(stack.slice(0, -1));
  }, [stack]);
  const screens = useMemo<Screens>(
    () => ({
      open: (screen) => {
        enter([...stack, screen]);
        setOpened((n) => n + 1);
      },
      swap: (screen) => {
        if (!screen) return back();
        enter([...stack.slice(0, -1), screen]);
        if (screen.key === undefined || screen.key !== stack.at(-1)?.key)
          setOpened((n) => n + 1);
      },
      closed,
    }),
    [enter, back, stack],
  );
  const screen = stack.at(-1) ?? null;
  const title = useScreenTitle(screen, methods.control, t);
  const view = useMemo<FormView>(
    () => ({ title, back: screen ? back : null, opened }),
    [title, screen, back, opened],
  );
  useLayoutEffect(() => {
    if (!host) return;
    host.show(view);
    return () => host.show(undefined);
  }, [host, view]);

  /** Opens what hides the first error, which then takes the focus. */
  const revealFirst = useCallback(() => {
    const wrong: Wrong = (path) => {
      if (typeof getFieldState(`${path}.draft`).error?.message === "string")
        return "own";
      return getFieldState(path).invalid ? "inside" : null;
    };
    const target = firstError(slots, "", wrong, form.defs, look);
    if (target) {
      // A hub issue may sit in a variant other than the one picked.
      for (const { path, index } of variantsTo(target)) {
        const draft = look(path);
        if (draft && isUnion(draft.draft) && draft.draft.pick !== index)
          setValue(path, { ...draft, draft: { ...draft.draft, pick: index } });
      }
      enter(screensTo(slots, target, ctx, look));
    }
    setReveal((r) => ({ ...r, count: r.count + 1, target }));
  }, [slots, getFieldState, look, form.defs, ctx, enter, setValue]);

  const refused = useCallback(
    (found: readonly IssueOut[], message: string | null) => {
      const unplaced = place(form, found, t, {
        misfit: (path) => typeof look(path)?.json === "string",
        has: (path) => look(path) !== undefined,
        rowOf: (path, key) => keyRow(look(path)?.draft, key),
        set: (path, text) => {
          hub.set(`${path}.draft`, text);
          setError(`${path}.draft`, { type: "hub", message: text });
        },
      });
      setAlert(message !== null && !found.length ? [message] : unplaced);
      revealFirst();
    },
    [form, t, look, setError, revealFirst, hub],
  );

  const opening = useRef(issues);
  useEffect(() => {
    // Once, as it opens: a form redrawn with new options keeps what the person has done since.
    const found = opening.current;
    opening.current = CLEAN;
    if (found.length) refused(found, null);
  }, [refused]);

  const submit = methods.handleSubmit(
    async (values) => {
      setAlert([]);
      hub.clear();
      try {
        await onSubmit(values);
      } catch (err) {
        if (err instanceof CallFailed) refused(err.issues, err.message);
        else refused([], err instanceof Error ? err.message : String(err));
      }
    },
    () => {
      setAlert([]);
      hub.clear();
      revealFirst();
    },
  );
  const busy = methods.formState.isSubmitting;
  const buttons = (
    <>
      {onCancel ? (
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={onCancel}
        >
          {t("action.cancel")}
        </Button>
      ) : null}
      <Button type="submit" form={formId} disabled={busy}>
        {submitLabel ?? t("form.save")}
      </Button>
    </>
  );

  return (
    <FormsProvider value={ctx}>
      <RevealProvider value={reveal}>
        <ScreensProvider value={screens}>
          {/* Around every screen: a text field on a nested one asks with its own loc. */}
          <SuggestProvider value={ask}>
            <Form {...methods}>
              <form
                id={formId}
                noValidate
                className="flex min-w-0 flex-col gap-6"
                onSubmit={(e) => void submit(e).catch(() => undefined)}
              >
                {screen ? (
                  <>
                    {host ? null : (
                      <ScreenHead
                        title={title ?? screen.title}
                        back={back}
                        opened={opened}
                        focused={headFocused}
                      />
                    )}
                    <ScreenBody key={screen.key} screen={screen} />
                  </>
                ) : (
                  <>
                    {children}
                    {form.root.kind === "object" && form.root.help ? (
                      <p className="text-sm text-muted-foreground">
                        {form.root.help}
                      </p>
                    ) : null}
                    {stale.length ? (
                      <p
                        role="note"
                        className="flex items-start gap-2 text-sm text-muted-foreground"
                      >
                        <Icon icon={WarningIcon} size="sm" tone="warning" />
                        <span className="min-w-0">
                          {t("form.removed", { keys: stale.join(", ") })}
                        </span>
                      </p>
                    ) : null}
                    <Fields slots={slots} scope={TOP} />
                  </>
                )}
                {alert.length ? (
                  <ErrorState
                    title={t("form.refused")}
                    message={
                      alert.length === 1 ? (
                        alert[0]
                      ) : (
                        <ul className="list-disc ps-4">
                          {alert.map((line) => (
                            <li key={line}>{line}</li>
                          ))}
                        </ul>
                      )
                    }
                  />
                ) : null}
                {host ? null : (
                  <div className="flex flex-wrap justify-end gap-2">
                    {buttons}
                  </div>
                )}
              </form>
            </Form>
          </SuggestProvider>
          {host?.footer ? createPortal(buttons, host.footer) : null}
        </ScreensProvider>
      </RevealProvider>
    </FormsProvider>
  );
}
