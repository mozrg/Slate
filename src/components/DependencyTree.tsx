import { useText } from "../translate";
import { useEffect, useState } from "react";
import { SlateDialog } from "./Dialog";
import { invoke } from "@tauri-apps/api/core";
import type { ModInfo } from "../bisect";

const BUILTIN = ["minecraft", "forge", "neoforge", "java", "fabricloader", "fabric-loader", "quilt_loader"];
const name = (file: string) => file.replace(/\.jar(\.disabled)?$/, "");

function Node({ mod, mods, seen }: { mod: ModInfo; mods: ModInfo[]; seen: string[] }) {
  const tr = useText();
  const children = [...new Set(mod.requires)].filter(id => !BUILTIN.includes(id) && !mod.provides.includes(id));
  return <ul className="ml-4 border-l border-white/10 pl-3 space-y-1">
    {children.map(id => {
      const dep = mods.find(m => m.enabled && m.provides.includes(id)) ?? mods.find(m => m.provides.includes(id));
      return <li key={id}>
        {dep ? <span className={dep.enabled ? "" : "text-amber-300"}>{name(dep.fileName)}{dep.enabled ? "" : tr(" (выключен)")}</span>
          : <span className="text-red-400">{id} {tr("(не установлен)")}</span>}
        {dep && !seen.includes(dep.fileName) && <Node mod={dep} mods={mods} seen={[...seen, dep.fileName]} />}
      </li>;
    })}
  </ul>;
}

export function DependencyTree({ instanceId, close }: { instanceId: string; close: () => void }) {
  const tr = useText();
  const [mods, setMods] = useState<ModInfo[] | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    invoke<ModInfo[]>("mod_graph", { instanceId }).then(setMods).catch(e => setError(String(e)));
  }, [instanceId]);
  const needs = (m: ModInfo) => m.requires.some(id => !BUILTIN.includes(id) && !m.provides.includes(id));
  const users = (m: ModInfo) => (mods ?? []).filter(o => o !== m && o.requires.some(id => !BUILTIN.includes(id) && m.provides.includes(id)));
  const shown = (mods ?? []).filter(m => (needs(m) || users(m).length) && m.fileName.toLowerCase().includes(query.toLowerCase()));
  return <SlateDialog title={tr("Зависимости модов")} close={close}>
    <input className="ui-input" placeholder={tr("Найти мод")} value={query} onChange={e => setQuery(e.target.value)} />
    <div className="space-y-3">
      {error && <p className="text-red-400">{error}</p>}
      {!mods && !error && <p>{tr("Читаю моды…")}</p>}
      {mods && !shown.length && <p className="text-white/60">{tr("Связей между модами не найдено.")}</p>}
      {shown.map(m => <div key={m.fileName}>
        <b className={m.enabled ? "" : "opacity-50"}>{name(m.fileName)}</b>
        {!!users(m).length && <div className="text-white/50">{tr("Нужен для:")} {users(m).map(u => name(u.fileName)).join(", ")}</div>}
        {needs(m) && <Node mod={m} mods={mods!} seen={[m.fileName]} />}
      </div>)}
    </div>
  </SlateDialog>;
}
