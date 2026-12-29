import { useText } from "../translate";
import { useState } from "react";
import type { HostedRoom } from "../rooms";
import type { Instance } from "../types";
import { SlateCheckbox, SlateNumberStepper, SlateSelect } from "./SlateUI";

interface Props {
  initial?: HostedRoom;
  defaultName: string;
  instances: Instance[];
  activeInstance: Instance | null;
  busy: boolean;
  save: (room: HostedRoom, open: boolean, share?: boolean) => void;
}

export function RoomForm({
  initial,
  defaultName,
  instances,
  activeInstance,
  busy,
  save,
}: Props) {
  const tr = useText();
  const [name, setName] = useState(initial?.name ?? defaultName);
  const [places, setPlaces] = useState(initial?.places ?? 8);
  const [share,setShare] = useState(false);
  const [approval, setApproval] = useState(initial?.approval ?? false);
  const [instanceId, setInstanceId] = useState(initial ? initial.instanceId : activeInstance?.id);
  const [port, setPort] = useState(initial?.manualPort ? String(initial.manualPort) : "");
  const missing = !!instanceId && !instances.some((i) => i.id === instanceId);
  const manualPort = port ? Number(port) : undefined;
  const valid =
    !!name.trim() &&
    (manualPort === undefined || (manualPort > 0 && manualPort <= 65535)) &&
    Number.isInteger(places) &&
    places >= 2 &&
    places <= 16;
  const ready = valid && !!instanceId && !missing;
  function submit(open: boolean) {
    if (!ready || busy) return;
    save(
      {
        ...initial,
        id: initial?.id ?? crypto.randomUUID(),
        name: name.trim(),
        places,
        approval,
        manualPort,
        instanceId,
      },
      open, open && share,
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
      {instances.length === 0 ? (
        <p className="text-white/60">{tr("Сначала создайте сборку.")}</p>
      ) : (
        <div className="flex items-center justify-between gap-3">
          <span>{tr("Сборка")}</span>
          <SlateSelect
            className="min-w-0 w-2/3"
            value={instanceId ?? ""}
            placeholder={tr("Выберите сборку")}
            onChange={(id) => setInstanceId(id || undefined)}
            disabled={busy}
            options={instances.map((i) => ({ value: i.id, label: i.name, meta: i.mcVersion }))}
          />
        </div>
      )}
      <details className="space-y-3">
        <summary className="cursor-pointer text-white/70">{tr("Дополнительно")}</summary>
        <div className="space-y-3 pt-3">
      {!initial && instanceId && <SlateCheckbox checked={share} onChange={setShare}
        label={tr("Раздавать моды, ресурспаки и шейдеры участникам сети")}/>}
      <label className="block space-y-1">
        <span>{tr("Порт Minecraft (необязательно)")}</span>
        <input
          className="ui-input"
          inputMode="numeric"
          maxLength={5}
          value={port}
          onChange={(e) => setPort(e.target.value.replace(/\D/g, ""))}
        />
        <span className="block text-xs text-white/55">
          {tr("Оставьте пустым: порт определится сам, когда вы откроете мир из этой сборки.")}
        </span>
      </label>
      <div className="flex items-center justify-between gap-2">
        <span>{tr("Мест вместе с вами")}</span>
        <div className="w-36">
          <SlateNumberStepper value={places} min={2} max={16} step={1} onChange={setPlaces} />
        </div>
      </div>
      <SlateCheckbox checked={approval} onChange={setApproval} label={tr("Подтверждать вход игроков")} />
        </div>
      </details>
      {(!valid || missing) && (
        <p className="text-amber-200">
          {missing
            ? tr("Прежняя сборка недоступна. Выберите другую.")
            : tr("Укажите название, порт от 1 до 65535 и от 2 до 16 мест.")}
        </p>
      )}
      <button className="ui-btn-primary w-full" disabled={!ready} onClick={() => submit(!initial)}>
        {initial ? tr("Сохранить") : tr("Создать сеть")}
      </button>
    </fieldset>
  );
}
