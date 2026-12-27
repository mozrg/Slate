import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

export const btn = "px-3 py-2 rounded-lg text-[13px] bg-white/5 hover:bg-white/10 disabled:opacity-40 cursor-pointer";
export const primary = "px-4 py-2 rounded-lg text-[13px] font-medium bg-[#ededed] hover:bg-white text-[#141415] disabled:opacity-40 cursor-pointer";
export const field = "px-3 py-2 rounded-lg border border-white/10 bg-black/20 text-[13px] min-w-0 w-full";
export const card = "rounded-[14px] bg-[#19191b] border border-white/10 p-5 space-y-3";

interface State { state: "online" | "playing" | "hosting" | "offline"; detail?: string; instance?:string; mc?:string; since?:number; code?: string }
interface Props { hosting: boolean; canJoin: boolean; join: (code: string) => void }

const social = <T,>(action: string, name?: string, code?: string) => invoke<T>("social", { action, name, code });
const label = (s?: State) =>
  !s ? "Проверяем…"
  : s.state === "hosting" ? `Открыл комнату «${s.detail}»`
  : s.state === "playing" ? "Играет"
  : s.state === "online" ? "В лаунчере" : "Не в сети";

export function Friends({ hosting, canJoin, join }: Props) {
  const [names, setNames] = useState<string[]>([]);
  const [states, setStates] = useState<Record<string, State>>({});
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [message, tell] = useState("");

  const run = async (task: () => Promise<void>) => {
    tell("");
    try { await task(); } catch (e) { tell(String(e)); }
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
      <strong>Друзья · в сети {online} из {names.length}</strong>
      {names.length === 0 && <p className="text-white/60">Пока никого. Обменяйтесь личными кодами ниже.</p>}
      {names.map(n => {
        const s = states[n];
        return <div key={n} className="flex items-center gap-3 flex-wrap">
          <span className={`size-2 rounded-full ${s && s.state !== "offline" ? "bg-[#4cc38a]" : "bg-white/20"}`} />
          <b>{n}</b>
          <span className="mr-auto text-white/60">{label(s)}{s?.instance&&" · "+s.instance+" · MC "+s.mc+(s.since?" · "+Math.max(0,Math.floor((Date.now()/1000-s.since)/60))+" мин":"")}</span>
          {s?.state === "hosting" && s.code && <button className={primary} disabled={!canJoin} onClick={() => join(s.code!)}>Присоединиться</button>}
          {hosting && s && s.state !== "offline" && <button className={btn} onClick={() => run(async () => { await social("invite", n); tell("Приглашение доставлено"); })}>Пригласить</button>}
          <button className={btn} onClick={() => run(async () => { await social("remove", n); await load(); })}>Удалить</button>
        </div>;
      })}
    </section>
    <section className={card}>
      <strong>Добавить друга</strong>
      <p className="text-white/60">Обменяться кодами нужно один раз. Друг тоже должен добавить ваш код, иначе статус не появится.</p>
      <button className={btn} onClick={() => run(async () => { await navigator.clipboard.writeText(await social<string>("copy")); tell("Ваш код скопирован"); })}>Скопировать мой код</button>
      <div className="grid gap-2 sm:grid-cols-[180px_1fr_auto]">
        <input className={field} placeholder="Имя друга" maxLength={48} value={name} onChange={e => setName(e.target.value)} />
        <input className={field} placeholder="Код друга SLATE-ID-…" value={code} onChange={e => setCode(e.target.value)} />
        <button className={primary} disabled={!name.trim() || !code.trim().startsWith("SLATE-ID-")}
          onClick={() => run(async () => { await social("link", name.trim(), code.trim()); setName(""); setCode(""); await load(); })}>Добавить</button>
      </div>
    </section>
    {message && <p className="text-white/70">{message}</p>}
  </div>;
}
