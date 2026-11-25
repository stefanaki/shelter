// The Bluetooth page (owners): look for audio devices in range and add one as an output.
import {
  Button,
  EmptyState,
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldTitle,
  operations,
  Section,
  Spinner,
  stateOf,
  useEntity,
  type Entity,
} from "@shelter/sdk";
import { BluetoothIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useT, type MessageKey } from "./i18n";
import type {
  BluetoothDevice,
  BluetoothState,
  PipewireOperations,
} from "./types.gen";

const pipewire = operations<PipewireOperations>();

export function BluetoothPage({ connection }: { connection: string }) {
  const entity = useEntity(`${connection}.bluetooth`);
  return entity ? <Devices entity={entity} /> : null;
}

function Devices({ entity }: { entity: Entity }) {
  const t = useT();
  // Pairing takes seconds; one device at a time.
  const [adding, setAdding] = useState<string | null>(null);
  const v = stateOf<BluetoothState>(entity);
  const scanning = !!v?.scanning;
  const devices = v?.devices ?? [];

  const scan = () =>
    void pipewire
      .call(entity.id, "pipewire.bluetooth.scan", {})
      .catch(() => undefined);
  const add = (device: BluetoothDevice) => {
    setAdding(device.address);
    void pipewire
      .call(entity.id, "pipewire.bluetooth.add", { address: device.address })
      .catch(() => undefined)
      .finally(() => setAdding(null));
  };

  return (
    <Section
      title={t("bt.devices")}
      actions={
        <Button variant="outline" size="sm" disabled={scanning} onClick={scan}>
          {scanning && <Spinner aria-hidden />}
          {scanning ? t("bt.scanning") : t("bt.scan")}
        </Button>
      }
    >
      <FieldDescription>{t("bt.hint")}</FieldDescription>
      {devices.length === 0 && !scanning && (
        <EmptyState icon={BluetoothIcon} title={t("bt.none")} />
      )}
      <FieldGroup>
        {devices.map((d) => (
          <Field key={d.address} orientation="horizontal">
            <FieldContent>
              <FieldTitle>{d.name}</FieldTitle>
              <FieldDescription>
                {[d.paired ? t("bt.paired") : null, t(signal(d.rssi))]
                  .filter(Boolean)
                  .join(" · ")}
              </FieldDescription>
            </FieldContent>
            <Button size="sm" disabled={adding !== null} onClick={() => add(d)}>
              {adding === d.address && <Spinner aria-hidden />}
              {adding === d.address ? t("bt.adding") : t("bt.add")}
            </Button>
          </Field>
        ))}
      </FieldGroup>
    </Section>
  );
}

function signal(rssi: number | null | undefined): MessageKey {
  if (rssi == null) return "bt.signal.none";
  if (rssi >= -60) return "bt.signal.strong";
  return rssi >= -75 ? "bt.signal.good" : "bt.signal.weak";
}
