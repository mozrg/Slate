import { useState } from "react";
import { useText } from "../translate";
import { SlateDialog } from "./Dialog";

export type Group = { name: string; members: string[] };
export function validGroups(value: unknown): value is Group[] {
  return Array.isArray(value) && value.every(g => g && typeof g.name === "string" &&
    g.name.trim() && Array.isArray(g.members) && g.members.every((n: unknown) => typeof n === "string"));
}

export function GroupEditor({ names, groups, current, save, close }: {
  names: string[]; groups: Group[]; current?: Group; save: (group?: Group) => void; close: () => void;
}) {
  const tr = useText();
  const [name, rename] = useState(current?.name ?? "");
  const [members, select] = useState(names.filter(n => current?.members.includes(n)));
  const duplicate = groups.some(g => g !== current && g.name.toLowerCase() === name.trim().toLowerCase());
  return <SlateDialog title={tr("Группы друзей")} close={close}>
    <div className="space-y-3">
      <input className="ui-input w-full" maxLength={40} placeholder={tr("Название группы")}
        aria-label={tr("Название группы")} value={name} onChange={e => rename(e.target.value)} />
      {duplicate && <p role="alert">{tr("Группа уже существует")}</p>}
      <div className="max-h-[42vh] overflow-auto">
        {names.map(n => <label key={n} className="flex items-center gap-2 py-2">
          <input type="checkbox" checked={members.includes(n)}
            onChange={e => select(e.target.checked ? [...members, n] : members.filter(x => x !== n))} />
          {n}
        </label>)}
      </div>
      <div className="flex gap-2">
        <button className="ui-btn-primary" disabled={duplicate || !name.trim() || !members.length}
          onClick={() => save({ name: name.trim(), members })}>{tr("Сохранить")}</button>
        {current && <button className="ui-btn" onClick={() => save()}>{tr("Удалить группу")}</button>}
      </div>
    </div>
  </SlateDialog>;
}
