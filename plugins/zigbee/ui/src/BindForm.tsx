import { CaretRightIcon } from "@phosphor-icons/react";
import {
  Button,
  cn,
  ResponsiveDialog,
  Spinner,
  type Entity,
} from "@shelter/sdk";
import { useEffect, useId, useMemo, useRef, useState, type Ref } from "react";
import { BindClusters } from "./BindClusters";
import {
  clusterName,
  isBindable,
  isReport,
  rowsOf,
  type BindingRow,
} from "./bindings";
import { BindPicker } from "./BindPicker";
import {
  bindCall,
  candidateEndpoints,
  choiceKey,
  deviceChoices,
  firstChoice,
  groupChoices,
  sendingEndpoints,
  type BindChoice,
} from "./bindTargets";
import { reasonOf, zigbee } from "./calls";
import { useNameCollator } from "./fleet";
import { PICK_ROW } from "./PickerParts";
import { byName, endpointName, useMemberCandidates } from "./groups";
import { useT } from "./i18n";
import { useConnectionDevices } from "./pairing";
import { isBatteryPowered } from "./presence";
import type { Bound, Cluster, DeviceEndpoint, DeviceState } from "./types.gen";

type Step = "source" | "target" | "clusters";

export function BindForm({
  connection,
  device,
  state,
  groups,
  waits,
  open,
  onOpenChange,
  onCall,
}: {
  connection: string;
  device: Entity;
  state: DeviceState;
  groups: readonly Entity[];
  waits: string | null;
  open: boolean;
  onOpenChange(open: boolean): void;
  onCall(row: BindingRow, call: Promise<Bound>): void;
}) {
  const t = useT();
  const sources = sendingEndpoints(state);
  const steps: Step[] =
    sources.length > 1
      ? ["source", "target", "clusters"]
      : ["target", "clusters"];
  const [step, setStep] = useState<Step>(steps[0]!);
  const [sourceNumber, setSourceNumber] = useState<number | null>(null);
  const [choice, setChoice] = useState<BindChoice | null>(null);
  const [chosen, setChosen] = useState<Cluster[]>([]);
  const [search, setSearch] = useState("");
  const [sending, setSending] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const searchField = useRef<HTMLInputElement>(null);
  const firstSource = useRef<HTMLButtonElement>(null);
  const sendingId = useId();
  const waitsId = useId();

  // A device whose state no longer sends anything a binding carries has nothing to bind.
  const sendsNothing = sources.length === 0;
  useEffect(() => {
    if (open && sendsNothing) close(false);
  });

  // A step back removes the Back that had the focus: the step's first control takes it. At the
  // source, that is the endpoint chosen before; at the target, the search.
  useEffect(() => {
    if (step === "source") firstSource.current?.focus();
    if (step === "target") searchField.current?.focus();
  }, [step]);

  const source =
    sources.find((endpoint) => endpoint.endpoint === sourceNumber) ??
    (sources.length === 1 ? sources[0]! : null);
  const sourceWords =
    sources.length > 1 && source
      ? t("bindings.sourceEndpoint", {
          device: device.name,
          endpoint: endpointName(source.name, source.endpoint, t),
        })
      : device.name;

  // The form starts afresh as it opens, not as it closes: a closing form keeps its step on
  // screen, and leaves the focus to go back to Bind.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setStep(steps[0]!);
      setSourceNumber(null);
      setChoice(null);
      setChosen([]);
      setSearch("");
      setRefused(null);
    }
  }
  const close = (next: boolean) => {
    if (sending) return;
    onOpenChange(next);
  };
  const at = steps.indexOf(step);
  const back =
    at > 0
      ? () => {
          setRefused(null);
          setStep(steps[at - 1]!);
        }
      : undefined;
  const choose = (picked: BindChoice) => {
    if (source === null) return;
    setChoice(picked);
    setChosen(firstChoice(source, picked));
    setRefused(null);
    setStep("clusters");
  };
  const submit = () => {
    if (
      source === null ||
      choice === null ||
      chosen.length === 0 ||
      sending ||
      waits !== null
    )
      return;
    const { args, row } = bindCall(device, source, choice, chosen);
    const call = zigbee.call(connection, "zigbee.bind", args, { quiet: true });
    setSending(true);
    setRefused(null);
    onCall(row, call);
    call.then(
      () => {
        setSending(false);
        onOpenChange(false);
      },
      (err: unknown) => {
        setSending(false);
        setRefused(reasonOf(err));
      },
    );
  };

  const what = {
    source: t("bind.sourceStep"),
    target: t("bind.targetStep"),
    clusters: t("bind.clustersStep"),
  }[step];
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={close}
      size="fixed"
      title={t("bind.title", { name: device.name })}
      description={t("bind.step", { step: at + 1, steps: steps.length, what })}
      back={back}
      backWaits={sending ? t("bind.sending") : null}
      scrollKey={step}
      initialFocus={steps[0] === "source" ? firstSource : searchField}
      footer={
        <>
          {/* What Cancel and Bind wait for. Always there, so the bind's wait is announced. */}
          <span id={sendingId} role="status" className="sr-only">
            {sending ? t("bind.sending") : ""}
          </span>
          <span id={waitsId} className="sr-only">
            {waits}
          </span>
          {/* They wait with aria-disabled, so they keep the focus. */}
          <Button
            variant="outline"
            aria-disabled={sending || undefined}
            aria-describedby={sending ? sendingId : undefined}
            className="aria-disabled:opacity-50"
            onClick={() => close(false)}
          >
            {t("firmware.unschedule")}
          </Button>
          {step === "clusters" && (
            <Button
              disabled={chosen.length === 0}
              aria-disabled={sending || waits !== null || undefined}
              aria-describedby={
                sending ? sendingId : waits !== null ? waitsId : undefined
              }
              aria-busy={sending}
              className="aria-disabled:opacity-50"
              onClick={submit}
            >
              {sending && (
                <Spinner aria-hidden className="motion-reduce:animate-none" />
              )}
              {t("bind.confirm")}
            </Button>
          )}
        </>
      }
    >
      {step === "source" && (
        <SourceStep
          device={device}
          sources={sources}
          chosen={sourceNumber}
          firstRef={firstSource}
          onChoose={(number) => {
            if (number !== sourceNumber) setChoice(null);
            setSourceNumber(number);
            setStep("target");
          }}
        />
      )}
      {step === "target" && source !== null && (
        <TargetStep
          connection={connection}
          device={device}
          source={source}
          groups={groups}
          search={search}
          onSearch={setSearch}
          chosen={choice === null ? null : choiceKey(choice)}
          onChoose={choose}
          searchRef={searchField}
          close={() => close(false)}
        />
      )}
      {step === "clusters" && source !== null && choice !== null && (
        <BindClusters
          device={device}
          source={source}
          sourceWords={sourceWords}
          choice={choice}
          chosen={chosen}
          onChosen={setChosen}
          sleepy={isBatteryPowered(state.info)}
          sending={sending}
          waits={waits}
          refused={refused}
        />
      )}
    </ResponsiveDialog>
  );
}

function SourceStep({
  device,
  sources,
  chosen,
  firstRef,
  onChoose,
}: {
  device: Entity;
  sources: readonly DeviceEndpoint[];
  chosen: number | null;
  firstRef: Ref<HTMLButtonElement>;
  onChoose(endpoint: number): void;
}) {
  const t = useT();
  const focused =
    sources.find((endpoint) => endpoint.endpoint === chosen) ?? sources[0];
  return (
    <ul
      aria-label={t("bind.sources", { name: device.name })}
      className="flex min-w-0 flex-col gap-2"
    >
      {sources.map((endpoint) => {
        const sends = endpoint.output_clusters
          .filter(isBindable)
          .map((cluster) => clusterName(cluster, t))
          .join(" · ");
        const count = rowsOf(endpoint).filter((row) => !isReport(row)).length;
        return (
          <li key={endpoint.endpoint} className="flex min-w-0">
            <button
              ref={endpoint === focused ? firstRef : undefined}
              type="button"
              aria-current={chosen === endpoint.endpoint || undefined}
              onClick={() => onChoose(endpoint.endpoint)}
              className={cn(
                PICK_ROW,
                "rounded-lg border",
                chosen === endpoint.endpoint && "bg-muted/50",
              )}
            >
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-medium">
                  {endpointName(endpoint.name, endpoint.endpoint, t)}
                </span>
                <span className="truncate text-xs text-muted-foreground">
                  {t("bindings.sends", { clusters: sends })}
                </span>
                <span className="truncate text-xs text-muted-foreground">
                  {count === 0
                    ? t("bindings.noBindings")
                    : t(
                        count === 1
                          ? "bindings.controlsOne"
                          : "bindings.controls",
                        {
                          count,
                        },
                      )}
                </span>
              </span>
              <CaretRightIcon
                aria-hidden
                className="size-4 shrink-0 text-muted-foreground"
              />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function TargetStep({
  connection,
  device,
  source,
  groups,
  ...picker
}: {
  connection: string;
  device: Entity;
  source: DeviceEndpoint;
  groups: readonly Entity[];
  search: string;
  onSearch(search: string): void;
  chosen: string | null;
  onChoose(choice: BindChoice): void;
  searchRef: Ref<HTMLInputElement>;
  close(): void;
}) {
  const collator = useNameCollator();
  const devices = useConnectionDevices(connection);
  const candidates = useMemberCandidates(connection);
  const sorted = useMemo(
    () => ({
      devices: [...devices].sort(byName(collator)),
      groups: [...groups].sort(byName(collator)),
    }),
    [devices, groups, collator],
  );
  const members = useMemo(
    () => candidateEndpoints(candidates, devices),
    [candidates, devices],
  );
  return (
    <BindPicker
      groups={groupChoices(source, sorted.groups, members)}
      devices={deviceChoices(source, device, sorted.devices)}
      {...picker}
    />
  );
}
