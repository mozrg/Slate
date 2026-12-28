import { useState } from "react";
import { Settings2 } from "lucide-react";
import type { Instance } from "../types";
import { usePreference } from "../preferences";
import { useText } from "../translate";
import { SlateDialog } from "./Dialog";

const sections = { recent: "Недавние сборки", frequent: "Больше всего времени", running: "Сейчас запущены" } as const;
type Section = keyof typeof sections;
export function validLayout(value: unknown): value is Section[] {
  return Array.isArray(value) && new Set(value).size === value.length &&
    value.every(k => typeof k === "string" && Object.hasOwn(sections, k));
}

export function LibraryLayout({ instances, open, children }: {
  instances: Instance[]; open: (id: string) => void; children: React.ReactNode;
}) {
  const tr = useText();
  const [layout, save, failed] = usePreference<Section[]>("slate.library.sections", [], validLayout);
  const [editing, edit] = useState(false);
  function move(i: number, offset: number) {
    const next = [...layout];
    next.splice(i + offset, 0, ...next.splice(i, 1));
    save(next);
  }
  return <>
    <div className="flex items-center gap-2">
      <button className="instance-icon-action" title={tr("Настроить главную")} aria-label={tr("Настроить главную")}
        onClick={() => edit(true)}><Settings2 size={16} /></button>
      {children}
    </div>
    {editing && <SlateDialog title={tr("Настроить главную")} close={() => edit(false)}>
      {[...layout, ...(Object.keys(sections) as Section[]).filter(k => !layout.includes(k))].map((k, i) =>
        <div key={k} className="flex items-center gap-2 py-2">
          <label className="flex items-center gap-2 flex-1">
            <input type="checkbox" checked={layout.includes(k)} onChange={e =>
              save(e.target.checked ? [...layout, k] : layout.filter(x => x !== k))} />
            {tr(sections[k])}
          </label>
          {layout.includes(k) && <>
            <button className="ui-btn" aria-label={tr("Выше")} disabled={!i} onClick={() => move(i, -1)}>↑</button>
            <button className="ui-btn" aria-label={tr("Ниже")} disabled={i === layout.length - 1} onClick={() => move(i, 1)}>↓</button>
          </>}
        </div>)}
      {failed && <p role="alert">{tr("Изменения сохранятся только до закрытия страницы")}</p>}
      <button className="ui-btn mt-3" onClick={() => edit(false)}>{tr("Закрыть")}</button>
    </SlateDialog>}
    {layout.map(k => {
      const score = (i: Instance) => k === "recent" ? i.lastPlayed ?? 0 : k === "frequent" ? i.playTimeSecs : Number(i.isRunning);
      const items = instances.filter(i => score(i) > 0).sort((a,b) => score(b) - score(a)).slice(0, 4);
      return items.length > 0 && <div key={k} className="flex w-full items-center gap-2 flex-wrap">
        <strong>{tr(sections[k])}</strong>
        {items.map(i => <button key={i.id} className="ui-btn max-w-52" onClick={() => open(i.id)}>
          <span className="truncate">{i.name}</span>
        </button>)}
      </div>;
    })}
  </>;
}
