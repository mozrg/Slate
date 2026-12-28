import { useText, type Translate, Language, translate } from "../translate";
import { useCallback, useContext, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { usePreference } from "../preferences";
import { GroupEditor, validGroups, type Group } from "./FriendGroups";

export const btn = "ui-btn";
export const primary = "ui-btn-primary";
export const field = "ui-input";
export const card = "ui-card space-y-3";

interface State { state: "online" | "playing" | "hosting" | "offline"; detail?: string; instance?:string; mc?:string; since?:number; code?: string }
interface Props { hosting: boolean; canJoin: boolean; join: (code: string) => void }

const social = <T,>(action: string, name?: string, code?: string) => invoke<T>("social", { action, name, code });
const label = (tr: Translate, s?: State) =>
  !s ? tr("Проверяем…")
  : s.state === "hosting" ? tr("Открыл комнату «{0}»", s.detail)
  : s.state === "playing" ? tr("Играет")
  : s.state === "online" ? tr("В лаунчере") : tr("Не в сети");

export function Friends({ hosting, canJoin, join }: Props) {
  const tr = useText();
  const lang = useContext(Language);
  const [names, setNames] = useState<string[]>([]);
  const [groups, saveGroups, failed] = usePreference<Group[]>("slate.friendGroups", [], validGroups);
  const [filter, setFilter] = useState("");
  const [editing, edit] = useState<Group | null | undefined>();
  const selected = groups.find(g => g.name === filter);
  const visible = selected ? names.filter(n => selected.members.includes(n)) : names;
  const [states, setStates] = useState<Record<string, State>>({});
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [message, tell] = useState("");

  const run = async (task: () => Promise<void>) => {
    tell("");
    try { await task(); } catch (e) { tell(translate(lang, String(e))); }
  };
  const load = useCallback(() => social<string[]>("list").then(list => setNames(list.sort())), []);
  useEffect(() => { void run(load); }, [load]);
  useEffect(() => {
    let current = true;
    const refresh = () => names.forEach(n =>
      social<State>("ping", n)
        .catch((): State => ({ state: "offline" }))
        .then(state => { if (current) setStates(old => ({ ...old, [n]: state })); }));
    refresh();
    const timer = setInterval(refresh, 15000);
    return () => { current = false; clearInterval(timer); };
  }, [names]);

  const online = names.filter(n => states[n] && states[n].state !== "offline").length;
  return <div className="space-y-4">
    <section className={card}>
      <strong>{tr("Друзья · в сети")} {online} {tr("из")} {names.length}</strong>
      {names.length === 0 && <p className="text-white/60">{tr("Пока никого. Обменяйтесь личными кодами ниже.")}</p>}
      {!!names.length && <div className="flex gap-2 flex-wrap items-center">
        {!!groups.length && <select className="ui-input max-w-52" aria-label={tr("Группы друзей")}
          value={selected?.name ?? ""} onChange={e => setFilter(e.target.value)}>
          <option value="">{tr("Все друзья")}</option>
          {groups.map(g => <option key={g.name} value={g.name}>{g.name}</option>)}
        </select>}
        {selected && <button className={btn} onClick={() => edit(selected)}>{tr("Изменить")}</button>}
        <button className={btn} onClick={() => edit(null)}>+ {tr("Новая группа")}</button>
      </div>}
      {failed && <p role="alert">{tr("Изменения сохранятся только до закрытия страницы")}</p>}
      {editing !== undefined && <GroupEditor names={names} groups={groups} current={editing ?? undefined}
        close={() => edit(undefined)} save={group => {
          const rest = groups.filter(g => g !== editing);
          saveGroups(group ? [...rest, group] : rest);
          setFilter(group?.name ?? "");
          edit(undefined);
        }} />}
      {visible.map(n => {
        const s = states[n];
        return <div key={n} className="flex items-center gap-3 flex-wrap">
          <span className={`size-2 rounded-full ${s && s.state !== "offline" ? "bg-[#4cc38a]" : "bg-white/20"}`} />
          <b>{n}</b>
          <span className="mr-auto text-white/60">{label(tr, s)}{s?.instance&&" · "+s.instance+" · MC "+s.mc+(s.since?" · "+Math.max(0,Math.floor((Date.now()/1000-s.since)/60))+tr(" мин"):"")}</span>
          {s?.state === "hosting" && s.code && <button className={primary} disabled={!canJoin} onClick={() => join(s.code!)}>{tr("Присоединиться")}</button>}
          {hosting && s && s.state !== "offline" && <button className={btn} onClick={() => run(async () => { await social("invite", n); tell(tr("Приглашение доставлено")); })}>{tr("Пригласить")}</button>}
          <button className={btn} onClick={() => run(async () => {
            await social("remove", n);
            saveGroups(groups.map(g => ({ ...g, members: g.members.filter(x => x !== n) })).filter(g => g.members.length));
            await load();
          })}>{tr("Удалить")}</button>
        </div>;
      })}
    </section>
    <section className={card}>
      <strong>{tr("Добавить друга")}</strong>
      <p className="text-white/60">{tr("Обменяться кодами нужно один раз. Друг тоже должен добавить ваш код, иначе статус не появится.")}</p>
      <button className={btn} onClick={() => run(async () => { await navigator.clipboard.writeText(await social<string>("copy")); tell(tr("Ваш код скопирован")); })}>{tr("Скопировать мой код")}</button>
      <div className="grid gap-2 sm:grid-cols-[180px_1fr_auto]">
        <input className={field} placeholder={tr("Имя друга")} maxLength={48} value={name} onChange={e => setName(e.target.value)} />
        <input className={field} placeholder={tr("Код друга SLATE-ID-…")} value={code} onChange={e => setCode(e.target.value)} />
        <button className={primary} disabled={!name.trim() || !code.trim().startsWith("SLATE-ID-")}
          onClick={() => run(async () => { await social("link", name.trim(), code.trim()); setName(""); setCode(""); await load(); })}>{tr("Добавить")}</button>
      </div>
    </section>
    {message && <p className="text-white/70">{message}</p>}
  </div>;
}
