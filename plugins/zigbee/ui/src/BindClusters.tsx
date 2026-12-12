import {
  ArrowDownIcon,
  BatteryMediumIcon,
  WarningCircleIcon,
  WarningIcon,
} from "@phosphor-icons/react";
import { Checkbox, type Entity, Label, useLocale } from "@shelter/sdk";
import { type ReactNode, useId } from "react";
import { clusterList, clusterName } from "./bindings";
import {
  type BindChoice,
  bindingTarget,
  boundOf,
  memberTakes,
  targetWords,
} from "./bindTargets";
import { KindTile } from "./DeviceIdentity";
import { groupLine } from "./BindPicker";
import { DeviceGlyph } from "./PickerParts";
import { endpointName, modelLine } from "./groups";
import { type Translate, useT } from "./i18n";
import { KIND_ICON } from "./kinds";
import { Notice } from "./surfaces";
import type { Cluster, DeviceEndpoint } from "./types.gen";

export function BindClusters({
  device,
  source,
  sourceWords,
  choice,
  chosen,
  onChosen,
  sleepy,
  sending,
  waits,
  refused,
}: {
  device: Entity;
  source: DeviceEndpoint;
  sourceWords: string;
  choice: BindChoice;
  chosen: readonly Cluster[];
  onChosen(clusters: Cluster[]): void;
  sleepy: boolean;
  sending: boolean;
  waits: string | null;
  refused: string | null;
}) {
  const t = useT();
  const locale = useLocale();
  const hintId = useId();
  // From the source's state now: a binding may arrive while the step shows.
  const bound = boundOf(source, bindingTarget(choice), choice.shared);
  const controls = chosen.every((cluster) =>
    source.output_clusters.includes(cluster),
  );
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Route
        from={
          <End
            glyph={<DeviceGlyph device={device} />}
            label={t("bind.from")}
            name={device.name}
            line={[
              endpointName(source.name, source.endpoint, t),
              modelLine(device, t),
            ]
              .filter((part) => part !== null)
              .join(" · ")}
          />
        }
        to={<ChoiceEnd choice={choice} t={t} />}
      />
      <fieldset
        aria-describedby={hintId}
        disabled={sending}
        className="flex min-w-0 flex-col gap-2"
      >
        <legend className="mb-2 text-sm font-medium">
          {t("bind.clusters")}
        </legend>
        <ul className="flex min-w-0 flex-col divide-y rounded-lg border">
          {choice.shared.map((cluster) => (
            <ClusterRow
              key={cluster}
              name={clusterName(cluster, t)}
              checked={chosen.includes(cluster)}
              note={clusterNote(
                bound.includes(cluster),
                memberTakes(source, choice, cluster),
                t,
              )}
              onChange={(checked) =>
                onChosen(
                  choice.shared.filter((each) =>
                    each === cluster ? checked : chosen.includes(each),
                  ),
                )
              }
            />
          ))}
        </ul>
        <p id={hintId} className="text-xs text-muted-foreground">
          {t(
            choice.kind === "group"
              ? "bind.clustersGroupHint"
              : "bind.clustersHint",
          )}
        </p>
      </fieldset>
      <p
        aria-live="polite"
        className="rounded-lg bg-muted/50 p-3 text-sm text-pretty"
      >
        {chosen.length === 0
          ? t("bind.noneChosen")
          : t(controls ? "bind.summaryControl" : "bind.summarySend", {
              source: sourceWords,
              target: targetWords(choice, t),
              clusters: clusterList(chosen, t, locale),
            })}
      </p>
      {sending && (
        // The form's footer says it to a screen reader, once.
        <p aria-hidden className="text-sm text-muted-foreground">
          {t("bind.sending")}
        </p>
      )}
      {sleepy && (
        <Notice
          tone="info"
          icon={BatteryMediumIcon}
          title={t("bind.sleepy", { name: device.name })}
        >
          {t("bind.sleepyHint")}
        </Notice>
      )}
      {waits !== null && (
        <Notice
          tone="warning"
          icon={WarningIcon}
          role="status"
          title={t("bind.waits")}
        >
          {waits}
        </Notice>
      )}
      {refused !== null && (
        <Notice
          tone="destructive"
          icon={WarningCircleIcon}
          role="status"
          title={t("bind.notBound")}
        >
          {refused}
        </Notice>
      )}
    </div>
  );
}

function clusterNote(
  bound: boolean,
  memberTakes: boolean | null,
  t: Translate,
): string | null {
  if (bound) return t("bind.bound");
  if (memberTakes === false) return t("bind.noMemberTakes");
  return null;
}

function ClusterRow({
  name,
  checked,
  note,
  onChange,
}: {
  name: string;
  checked: boolean;
  note: string | null;
  onChange(checked: boolean): void;
}) {
  const boxId = useId();
  const noteId = useId();
  return (
    <li className="flex min-w-0 items-center gap-3 pr-3 transition-colors hover:bg-muted/50 motion-reduce:transition-none">
      <Checkbox
        id={boxId}
        checked={checked}
        aria-describedby={note === null ? undefined : noteId}
        onCheckedChange={(next) => onChange(next === true)}
        className="ml-3"
      />
      <Label
        htmlFor={boxId}
        className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center py-2 font-normal"
      >
        <span className="truncate">{name}</span>
      </Label>
      {note !== null && (
        <span id={noteId} className="shrink-0 text-xs text-muted-foreground">
          {note}
        </span>
      )}
    </li>
  );
}

function Route({ from, to }: { from: ReactNode; to: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-lg border p-3">
      {from}
      <ArrowDownIcon
        aria-hidden
        className="ml-2.5 size-4 shrink-0 text-muted-foreground"
      />
      {to}
    </div>
  );
}

function End({
  glyph,
  label,
  name,
  line,
}: {
  glyph: ReactNode;
  label: string;
  name: string;
  line: string;
}) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      {glyph}
      <div className="flex min-w-0 flex-col">
        <span className="truncate text-sm font-medium">
          <span className="sr-only">{label}: </span>
          {name}
        </span>
        <span className="truncate text-xs text-muted-foreground">{line}</span>
      </div>
    </div>
  );
}

function ChoiceEnd({ choice, t }: { choice: BindChoice; t: Translate }) {
  if (choice.kind === "group")
    return (
      <End
        glyph={<KindTile icon={KIND_ICON["zigbee.group"]} size="sm" />}
        label={t("bind.to")}
        name={choice.group.name}
        line={groupLine(choice.group, t)}
      />
    );
  return (
    <End
      glyph={<DeviceGlyph device={choice.device} />}
      label={t("bind.to")}
      name={choice.device.name}
      line={[
        endpointName(choice.endpoint.name, choice.endpoint.endpoint, t),
        modelLine(choice.device, t),
      ]
        .filter((part) => part !== null)
        .join(" · ")}
    />
  );
}
