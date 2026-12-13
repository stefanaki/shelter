import {
  Button,
  ConfirmDialog,
  EmptyState,
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldTitle,
  operations,
  Section,
  Spinner,
  Stack,
  stateOf,
  useEntity,
  type Entity,
} from "@shelter/sdk";
import { BluetoothIcon } from "@phosphor-icons/react";
import { useState, type ReactNode } from "react";
import { useT, type MessageKey } from "./i18n";
import type {
  AudioOutputState,
  BluetoothDevice,
  BluetoothState,
  PairedDevice,
  PipewireOperations,
} from "./types.gen";

const pipewire = operations<PipewireOperations>();

export function BluetoothPage({ connection }: { connection: string }) {
  const entity = useEntity(`${connection}.bluetooth`);
  return entity ? <Devices entity={entity} /> : null;
}

/** The paired devices, which a person connects, disconnects and forgets, above the ones a
 * scan found in range, which they add. */
function Devices({ entity }: { entity: Entity }) {
  const t = useT();
  // Pairing takes seconds; one device at a time.
  const [adding, setAdding] = useState<string | null>(null);
  const [forgetting, setForgetting] = useState<PairedDevice | null>(null);
  const v = stateOf<BluetoothState>(entity);
  const scanning = !!v?.scanning;
  const paired = v?.paired ?? [];
  const pairedAt = new Set(paired.map((d) => d.address));
  // A paired device the scan heard is listed once, with the paired ones.
  const nearby = (v?.devices ?? []).filter((d) => !pairedAt.has(d.address));

  const scan = () =>
    void pipewire
      .call(entity.id, "pipewire.bluetooth.scan", {})
      .catch(() => undefined);
  // A device that gives no name makes an output named in the person's language; one
  // that gives a name keeps it, whatever its length, as the hub reads it from BlueZ.
  const add = (address: string, name: string | null) => {
    setAdding(address);
    void pipewire
      .call(
        entity.id,
        "pipewire.bluetooth.add",
        name === null ? { address, name: t("bt.unnamedOutput") } : { address },
      )
      .catch(() => undefined)
      .finally(() => setAdding(null));
  };

  const scanButton = (
    <Button variant="outline" size="sm" disabled={scanning} onClick={scan}>
      {scanning && <Spinner aria-hidden />}
      {scanning ? t("bt.scanning") : t("bt.scan")}
    </Button>
  );
  const addButton = (address: string, name: string | null) => (
    <Button
      variant="outline"
      size="sm"
      disabled={adding !== null}
      onClick={() => add(address, name)}
    >
      {adding === address && <Spinner aria-hidden />}
      {adding === address ? t("bt.adding") : t("bt.add")}
    </Button>
  );
  return (
    <Stack gap={6}>
      <Section title={t("bt.paired")}>
        {paired.length === 0 ? (
          <EmptyState icon={BluetoothIcon} title={t("bt.noPaired")} />
        ) : (
          <FieldGroup>
            {paired.map((d) =>
              d.output === null ? (
                <PairedRow
                  key={d.address}
                  device={d}
                  description={t("bt.notAnOutput")}
                  onForget={() => setForgetting(d)}
                >
                  {addButton(d.address, d.name)}
                </PairedRow>
              ) : (
                <OutputRow
                  key={d.address}
                  device={d}
                  output={d.output}
                  onForget={() => setForgetting(d)}
                />
              ),
            )}
          </FieldGroup>
        )}
      </Section>
      <Section title={t("bt.nearby")} actions={scanButton}>
        <FieldDescription>{t("bt.hint")}</FieldDescription>
        {nearby.length === 0 && !scanning && (
          <EmptyState icon={BluetoothIcon} title={t("bt.none")} />
        )}
        <FieldGroup>
          {nearby.map((d) => (
            <Field key={d.address} orientation="horizontal">
              <FieldContent>
                <FieldTitle>{d.name ?? t("bt.unnamed")}</FieldTitle>
                <FieldDescription>
                  {[d.paired ? t("bt.paired") : null, t(signal(d))]
                    .filter(Boolean)
                    .join(" · ")}
                </FieldDescription>
              </FieldContent>
              {addButton(d.address, d.name)}
            </Field>
          ))}
        </FieldGroup>
      </Section>
      <ConfirmDialog
        open={forgetting !== null}
        onOpenChange={(open) => {
          if (!open) setForgetting(null);
        }}
        title={
          forgetting?.name
            ? t("bt.forgetTitle", { name: forgetting.name })
            : t("bt.forgetUnnamed")
        }
        description={t(
          forgetting?.output ? "bt.forgetOutput" : "bt.forgetText",
        )}
        operations={pipewire}
        target={entity.id}
        op="pipewire.bluetooth.forget"
        args={{ address: forgetting?.address ?? "" }}
        confirmText={t("bt.forget")}
        destructive
      />
    </Stack>
  );
}

/** A paired device that is an output: connected or not, and a button that changes it. */
function OutputRow({
  device,
  output,
  onForget,
}: {
  device: PairedDevice;
  output: string;
  onForget(): void;
}) {
  const t = useT();
  const entity = useEntity(output);
  const v = stateOf<AudioOutputState>(entity);
  const [busy, setBusy] = useState(false);
  const connect = (connected: boolean) => {
    setBusy(true);
    void pipewire
      .call(output, "media.audio_output.connect", { connected })
      .catch(() => undefined)
      .finally(() => setBusy(false));
  };
  return (
    <PairedRow
      device={device}
      description={
        v && t(v.connected ? "audio.connected" : "audio.notConnected")
      }
      onForget={onForget}
    >
      {v && (
        <Button
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => connect(!v.connected)}
        >
          {busy && <Spinner aria-hidden />}
          {t(v.connected ? "audio.disconnect" : "bt.connect")}
        </Button>
      )}
    </PairedRow>
  );
}

function PairedRow({
  device,
  description,
  onForget,
  children,
}: {
  device: PairedDevice;
  description: ReactNode;
  onForget(): void;
  children?: ReactNode;
}) {
  const t = useT();
  return (
    <Field orientation="horizontal">
      <FieldContent>
        <FieldTitle>{device.name ?? t("bt.unnamed")}</FieldTitle>
        <FieldDescription>{description}</FieldDescription>
      </FieldContent>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
        {children}
        <Button variant="ghost" size="sm" onClick={onForget}>
          {t("bt.forget")}
        </Button>
      </div>
    </Field>
  );
}

function signal(d: BluetoothDevice): MessageKey {
  const rssi = d.rssi;
  if (rssi == null) return "bt.signal.none";
  if (rssi >= -60) return "bt.signal.strong";
  return rssi >= -75 ? "bt.signal.good" : "bt.signal.weak";
}
