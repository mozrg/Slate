import { useText } from "../translate";
import { useEffect, useState } from "react";
import type { HostedRoom } from "../rooms";
import type { Instance } from "../types";
import { SlateCheckbox, SlateNumberStepper, SlateSelect } from "./SlateUI";

interface Props {
  initial?: HostedRoom;
  defaultName: string;
  instances: Instance[];
  activeInstance: Instance | null;
  detectedLanPort: number | null;
  active: boolean;
  busy: boolean;
  save: (room: HostedRoom, open: boolean, share?: boolean) => void;
}

export function RoomForm({
  initial,
  defaultName,
  instances,
  activeInstance,
  detectedLanPort,
  active,
  busy,
  save,
}: Props) {
  const tr = useText();
  const [name, setName] = useState(initial?.name ?? defaultName);
  const [places, setPlaces] = useState(initial?.places ?? 8);
  const [share,setShare] = useState(false);
  const [approval, setApproval] = useState(initial?.approval ?? false);
  const [instanceId, setInstanceId] = useState(initial ? initial.instanceId : activeInstance?.id);
  const [world, setWorld] = useState(Boolean(initial?.port || detectedLanPort));
  const [port, setPort] = useState(detectedLanPort ?? initial?.port ?? 25565);
  useEffect(() => {
    if (detectedLanPort) {setPort(detectedLanPort);setWorld(true);}
  }, [detectedLanPort]);
  const missing = !!instanceId && !instances.some((i) => i.id === instanceId);
  const valid =
    !!name.trim() &&
    (!world || (Number.isInteger(port) && port > 0 && port <= 65535)) &&
    Number.isInteger(places) &&
    places >= 2 &&
    places <= 16;
  function submit(open: boolean) {
    if (!valid || busy || missing || (open && active)) return;
    save(
      {
        ...initial,
        id: initial?.id ?? crypto.randomUUID(),
        name: name.trim(),
        places,
        approval,
        port: world ? port : undefined,
        instanceId,
      },
      open, open && share && !!instanceId,
    );
  }
  return (
    <fieldset disabled={busy} className="space-y-3 min-w-0">
      <input
        className="ui-input"
        aria-label={tr("Название комнаты")}
        placeholder={tr("Название комнаты")}
        value={name}
        maxLength={48}
        onChange={(e) => setName(e.target.value)}
      />
      {(instances.length > 1 || (initial && instances.length > 0) || missing) && (
        <div className="flex items-center justify-between gap-3">
          <span>{tr("Сборка")}</span>
          <SlateSelect
            className="min-w-0 w-2/3"
            value={instanceId ?? ""}
            placeholder={tr("Выберите сборку")}
            onChange={(id) => setInstanceId(id || undefined)}
            disabled={busy}
            options={[
              ...instances.map((i) => ({ value: i.id, label: i.name, meta: i.mcVersion })),
              { value: "", label: tr("Без сборки") },
            ]}
          />
        </div>
      )}
      {!active && instanceId && <SlateCheckbox checked={share} onChange={setShare}
        label={tr("Раздавать моды, ресурспаки и шейдеры участникам сети")}/>}
      <SlateCheckbox checked={world} onChange={setWorld} label={tr("Подключить мир Minecraft")} />
      <div className="network-fold" data-open={world} inert={!world}>
      <div className="flex items-center justify-between gap-2 overflow-hidden">
        <span>{tr("Порт Minecraft")}</span>
        <div className="w-36">
          <SlateNumberStepper value={port} min={1} max={65535} step={1} onChange={setPort} />
        </div>
      </div>
      </div>
      <div className="flex items-center justify-between gap-2">
        <span>{tr("Мест вместе с вами")}</span>
        <div className="w-36">
          <SlateNumberStepper value={places} min={2} max={16} step={1} onChange={setPlaces} />
        </div>
      </div>
      <SlateCheckbox checked={approval} onChange={setApproval} label={tr("Подтверждать вход игроков")} />
      {(!valid || missing) && (
        <p className="text-amber-200">
          {missing
            ? tr("Прежняя сборка недоступна. Выберите другую.")
            : tr("Укажите название, порт от 1 до 65535 и от 2 до 16 мест.")}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {!active && (
          <button className="ui-btn-primary grow" disabled={!valid || missing} onClick={() => submit(true)}>
            {initial ? tr("Войти в сеть") : tr("Создать сеть")}
          </button>
        )}
        <button
          className={(active ? "ui-btn-primary" : "ui-btn") + " grow"}
          disabled={!valid || missing}
          onClick={() => submit(false)}
        >
          {initial ? tr("Сохранить") : active ? tr("Создать сеть") : tr("Только создать")}
        </button>
      </div>
    </fieldset>
  );
}
