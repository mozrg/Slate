import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { invoke } from "@tauri-apps/api/core";
import { api } from "../api";
import { compareContent } from "../compare";
import type { ContentKind, Instance } from "../types";

const button = "rounded-lg bg-white/10 px-3 py-1.5 hover:bg-white/15 disabled:opacity-40 cursor-pointer";

function Dialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [close]);
  return createPortal(
    <div className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-6" onClick={close}>
      <div role="dialog" aria-label={title} onClick={e => e.stopPropagation()}
        className="w-full max-w-lg max-h-[80vh] overflow-auto space-y-3 rounded-xl bg-[#19191b] border border-white/10 p-5 text-[13px] text-[#ededed]">
        <div className="flex items-center gap-3"><strong className="mr-auto">{title}</strong>
          <button className="cursor-pointer" aria-label="Закрыть" onClick={close}>✕</button></div>
        {children}
      </div>
    </div>, document.body);
}

const Check = ({ label, checked, toggle }: { label: string; checked: boolean; toggle: () => void }) =>
  <label className="flex items-center gap-2 cursor-pointer"><input type="checkbox" checked={checked} onChange={toggle} />{label}</label>;
const flip = (list: string[], id: string) => list.includes(id) ? list.filter(x => x !== id) : [...list, id];

const PARTS: [string, string, string[]][] = [
  ["mods", "Моды", ["mods"]],
  ["config", "Настройки модов", ["config", "defaultconfigs"]],
  ["saves", "Миры", ["saves"]],
  ["resourcepacks", "Ресурспаки", ["resourcepacks"]],
  ["shaderpacks", "Шейдеры", ["shaderpacks"]],
  ["options", "Настройки игры и список серверов", ["options.txt", "servers.dat"]],
  ["screenshots", "Скриншоты", ["screenshots"]],
];

export function DuplicateDialog({ instance, close, done, notify }: {
  instance: Instance; close: () => void; done: (copy: Instance) => void; notify: (m: string, k?: "error") => void;
}) {
  const [name, setName] = useState(instance.name + " — копия");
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
  return <Dialog title="Дублировать сборку" close={close}>
    <input className="w-full px-3 py-2 rounded-lg bg-black/20 border border-white/10" value={name} maxLength={64} onChange={e => setName(e.target.value)} />
    <p className="text-white/60">Что перенести:</p>
    {PARTS.map(([id, label]) => <Check key={id} label={label} checked={!off.includes(id)} toggle={() => setOff(flip(off, id))} />)}
    <button className={button} disabled={busy || !name.trim()} onClick={copy}>{busy ? "Копируем…" : "Создать копию"}</button>
  </Dialog>;
}

const KINDS: [ContentKind, string][] = [["mod", "Моды"], ["resourcepack", "Ресурспаки"], ["shader", "Шейдеры"]];

export function CompareDialog({ instance, instances, close }: { instance: Instance; instances: Instance[]; close: () => void }) {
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
    Promise.all(KINDS.map(async ([kind, label]) => [label, compareContent(
      await api.listInstalledContent(instance.id, kind), await api.listInstalledContent(otherId, kind))] as const))
      .then(rows => { if (current) setResult(rows.map(r => [r[0], r[1]])); })
      .catch(e => { if (current) setError(String(e)); });
    return () => { current = false; };
  }, [instance.id, otherId]);
  const list = (title: string, items: string[]) => !!items.length &&
    <div><p className="text-white/60">{title} ({items.length})</p><ul className="list-disc pl-5 break-all">{items.map((x, n) => <li key={n}>{x}</li>)}</ul></div>;
  if (!other) return <Dialog title="Сравнить сборки" close={close}><p>Нужна вторая сборка.</p></Dialog>;
  const settings = ([["Minecraft", "mcVersion"], ["Загрузчик", "loader"], ["Версия загрузчика", "loaderVersion"], ["Память, МБ", "memoryMb"]] as const)
    .filter(([, key]) => instance[key] !== other[key]);
  return <Dialog title="Сравнить сборки" close={close}>
    <select className="w-full px-3 py-2 rounded-lg bg-[#232325] border border-white/10" value={otherId} onChange={e => setOther(e.target.value)}>
      {others.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
    </select>
    {settings.map(([label, key]) => <p key={key}>{label}: {String(instance[key] ?? "—")} → {String(other[key] ?? "—")}</p>)}
    {error && <p className="text-red-400">{error}</p>}
    {!result && !error && <p>Сравниваем…</p>}
    {result?.map(([label, diff]) => <section key={label} className="space-y-1">
      <b>{label}</b>
      {list(`Только в «${instance.name}»`, diff.onlyA)}
      {list(`Только в «${other.name}»`, diff.onlyB)}
      {list("Разные версии", diff.changed)}
      {!diff.onlyA.length && !diff.onlyB.length && !diff.changed.length && <p className="text-white/50">Различий нет</p>}
    </section>)}
  </Dialog>;
}

const PAGE_ITEMS = [["mods", "Показатель: моды"], ["memory", "Показатель: память"], ["java", "Показатель: Java"],
  ["playtime", "Показатель: время в игре"], ["browse", "Кнопка: каталог модов"], ["configure", "Кнопка: параметры"],
  ["folder", "Кнопка: папка"]];
const KEY = "slate.instance.hidden";

export function usePageSettings() {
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
    dialog: open && <Dialog title="Настроить страницу сборки" close={() => setOpen(false)}>
      {PAGE_ITEMS.map(([id, label]) => <Check key={id} label={label} checked={!hidden.includes(id)} toggle={() => toggle(id)} />)}
    </Dialog>,
  };
}
