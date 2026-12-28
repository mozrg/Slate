import { useText } from "../translate";
import { useEffect, useState, } from "react";
import { SlateDialog } from "./Dialog";
import { SlateCheckbox, SlateSelect } from "./SlateUI";
import { invoke } from "@tauri-apps/api/core";
import { api } from "../api";
import { compareContent } from "../compare";
import type { Instance } from "../types";

const button = "ui-btn";
const Dialog = SlateDialog;

const Check = ({ label, checked, toggle }: { label: string; checked: boolean; toggle: () => void }) =>
  <SlateCheckbox className="flex w-full" checked={checked} onChange={toggle} label={label} />;
const flip = (list: string[], id: string) => list.includes(id) ? list.filter(x => x !== id) : [...list, id];

const PARTS = [
  ["mods", "Моды", ["mods"]],
  ["config", "Настройки модов", ["config", "defaultconfigs"]],
  ["saves", "Миры", ["saves"]],
  ["resourcepacks", "Ресурспаки", ["resourcepacks"]],
  ["shaderpacks", "Шейдеры", ["shaderpacks"]],
  ["options", "Настройки игры и список серверов", ["options.txt", "servers.dat"]],
  ["screenshots", "Скриншоты", ["screenshots"]],
] as const;

export function DuplicateDialog({ instance, close, done, notify }: {
  instance: Instance; close: () => void; done: (copy: Instance) => void; notify: (m: string, k?: "error") => void;
}) {
  const tr = useText();
  const [name, setName] = useState(instance.name + tr(" — копия"));
  const [off, setOff] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const copy = async () => {
    setBusy(true);
    try {
      const skip = PARTS.filter(([id]) => off.includes(id)).flatMap(part => part[2]);
      done(await invoke<Instance>("duplicate_instance", { instanceId: instance.id, newName: name, skip }));
      close();
    } catch (e) {
      notify(String(e), "error");
      setBusy(false);
    }
  };
  return <Dialog title={tr("Дублировать сборку")} close={close}>
    <input className="ui-input" value={name} maxLength={64} onChange={e => setName(e.target.value)} />
    <p className="text-white/60">{tr("Что перенести:")}</p>
    {PARTS.map(([id, label]) => <Check key={id} label={tr(label)} checked={!off.includes(id)} toggle={() => setOff(flip(off, id))} />)}
    <button className={button} disabled={busy || !name.trim()} onClick={copy}>{busy ? tr("Копируем…") : tr("Создать копию")}</button>
  </Dialog>;
}

const KINDS = [["mod", "Моды"], ["resourcepack", "Ресурспаки"], ["shader", "Шейдеры"]] as const;

export function CompareDialog({ instance, instances, close }: { instance: Instance; instances: Instance[]; close: () => void }) {
  const tr = useText();
  const others = instances.filter(i => i.id !== instance.id);
  const [otherId, setOther] = useState(others[0]?.id ?? "");
  const [result, setResult] = useState<[string, ReturnType<typeof compareContent>][] | null>(null);
  const [error, setError] = useState("");
  const other = others.find(i => i.id === otherId);
  useEffect(() => {
    if (!otherId) return;
    let current = true;
    setResult(null);
    setError("");
    Promise.all(KINDS.map(async ([kind, label]) => [tr(label), compareContent(
      await api.listInstalledContent(instance.id, kind), await api.listInstalledContent(otherId, kind))] as const))
      .then(rows => { if (current) setResult(rows.map(r => [r[0], r[1]])); })
      .catch(e => { if (current) setError(String(e)); });
    return () => { current = false; };
  }, [instance.id, otherId, tr]);
  const list = (title: string, items: string[]) => !!items.length &&
    <div><p className="text-white/60">{title} ({items.length})</p><ul className="list-disc pl-5 break-all">{items.map((x, n) => <li key={n}>{x}</li>)}</ul></div>;
  if (!other) return <Dialog title={tr("Сравнить сборки")} close={close}><p>{tr("Нужна вторая сборка.")}</p></Dialog>;
  const settings = ([["Minecraft", "mcVersion"], [tr("Загрузчик"), "loader"], [tr("Версия загрузчика"), "loaderVersion"], [tr("Память, МБ"), "memoryMb"]] as const)
    .filter(([, key]) => instance[key] !== other[key]);
  return <Dialog title={tr("Сравнить сборки")} close={close}>
    <SlateSelect value={otherId} onChange={setOther} options={others.map(i => ({ value: i.id, label: i.name }))} />
    {settings.map(([label, key]) => <p key={key}>{label}: {String(instance[key] ?? "—")} → {String(other[key] ?? "—")}</p>)}
    {error && <p className="text-red-400">{error}</p>}
    {!result && !error && <p>{tr("Сравниваем…")}</p>}
    {result?.map(([label, diff]) => <section key={label} className="space-y-1">
      <b>{label}</b>
      {list(tr("Только в «{0}»", instance.name), diff.onlyA)}
      {list(tr("Только в «{0}»", other.name), diff.onlyB)}
      {list(tr("Разные версии"), diff.changed)}
      {!diff.onlyA.length && !diff.onlyB.length && !diff.changed.length && <p className="text-white/50">{tr("Различий нет")}</p>}
    </section>)}
  </Dialog>;
}

const PAGE_ITEMS = [["mods", "Показатель: моды"], ["memory", "Показатель: память"], ["java", "Показатель: Java"],
  ["playtime", "Показатель: время в игре"], ["browse", "Кнопка: каталог модов"], ["configure", "Кнопка: параметры"],
  ["folder", "Кнопка: папка"]] as const;
const KEY = "slate.instance.hidden";

export function usePageSettings() {
  const tr = useText();
  const [hidden, setHidden] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem(KEY) ?? "[]"); } catch { return []; }
  });
  const [open, setOpen] = useState(false);
  const toggle = (id: string) => {
    const next = flip(hidden, id);
    localStorage.setItem(KEY, JSON.stringify(next));
    setHidden(next);
  };
  return {
    show: (id: string) => !hidden.includes(id),
    open: () => setOpen(true),
    dialog: open && <Dialog title={tr("Настроить страницу сборки")} close={() => setOpen(false)}>
      {PAGE_ITEMS.map(([id, label]) => <Check key={id} label={tr(label)} checked={!hidden.includes(id)} toggle={() => toggle(id)} />)}
    </Dialog>,
  };
}
