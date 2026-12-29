import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { MessageSquare, Send, Pencil, ChevronDown } from "lucide-react";
import { useText } from "../translate";
import { PlayerHead } from "./SlateVisuals";
import { skinOf } from "../coopSkins";
import type { Network } from "../network";

export function LivePort({ port, manual, apply, busy }: {
  port:number; manual?:number; apply:(manual?:number)=>Promise<void>; busy:boolean;
}) {
  const tr = useText();
  const [editing, edit] = useState(false);
  const [value, set] = useState("");
  const next = value ? Number(value) : undefined;
  const valid = next === undefined || (next > 0 && next <= 65535);
  return <div className="flex items-center flex-wrap gap-2 text-white/65">
    {editing ? <form className="flex gap-2 items-center flex-wrap animate-slate-enter" onSubmit={async e=>{
      e.preventDefault();
      if (!busy && valid) {await apply(next); edit(false);}
    }}>
      <span>{tr("Порт Minecraft")}</span>
      <input className="ui-input w-28" inputMode="numeric" maxLength={5} autoFocus placeholder={tr("Авто")}
        aria-label={tr("Порт Minecraft")} value={value} onChange={e=>set(e.target.value.replace(/\D/g, ""))}/>
      <button type="submit" className="ui-btn-primary" disabled={busy || !valid}>{tr("Сохранить")}</button>
      <button type="button" className="ui-btn" onClick={()=>edit(false)}>{tr("Отмена")}</button>
    </form> : <>
      <button className="ui-btn animate-slate-enter" disabled={busy} onClick={()=>{set(manual ? String(manual) : "");edit(true)}}>
        <Pencil size={14}/>{tr("Порт Minecraft")} · {port || "—"}
      </button>
      <span className="text-xs">{manual ? tr("Введён вручную") : tr("Авто")}</span>
    </>}
  </div>;
}

export function NetworkPanel({ network, activeNames }: {network:Network; activeNames:string[]}) {
  const tr = useText();
  const [open, toggle] = useState(false);
  const [value, set] = useState("");
  const [busy, sending] = useState(false);
  const [error, fail] = useState("");
  const log = useRef<HTMLDivElement>(null);
  const last = network.messages.at(-1)?.id ?? 0;
  const [seen, read] = useState(0);
  useEffect(()=>{
    if (open && log.current) {log.current.scrollTop=log.current.scrollHeight;read(last)}
  },[last,open]);
  return <section className="ui-card space-y-2">
    {network.members.filter(m=>!activeNames.includes(m.name)).map(m=>
      <div key={m.id} className="flex gap-2 items-center text-white/70 animate-slate-enter">
        <span className={"size-2 rounded-full transition-colors "+(m.online?"bg-[#4cc38a]":"bg-white/20")}/>
        <PlayerHead username={m.name} skinDataUrl={skinOf(m.name)} size={24}/>
        <span className="truncate">{m.name}</span>
        <span className="ml-auto text-xs">{m.online ? tr("В сети") : tr("Не в сети")}</span>
      </div>)}
    <button className="flex w-full items-center gap-2 py-1" aria-expanded={open} onClick={()=>toggle(!open)}>
      <MessageSquare size={16}/> {tr("Чат сети")}
      {!open && last>seen && <span className="text-[var(--accent)]">{last-seen}</span>}
      <ChevronDown size={16} className={"ml-auto transition-transform "+(open?"rotate-180":"")}/>
    </button>
    <div className="network-fold" data-open={open} inert={!open}>
      <div className="overflow-hidden">
        <div ref={log} role="log" className="max-h-60 overflow-y-auto space-y-1 py-2 select-text">
          {network.messages.map(m=><div key={m.id} className="animate-slate-enter break-words">
            <time className="text-white/40 mr-2 text-xs">{new Date(m.time*1000).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})}</time>
            <b className={m.mine?"text-[var(--accent)]":"text-white/75"}>{m.mine?tr("Вы"):m.name}</b> {m.text}
          </div>)}
        </div>
        <form className="flex gap-2" onSubmit={async e=>{
          e.preventDefault();
          if (!value.trim() || busy) return;
          sending(true); fail("");
          try {
            await invoke("room_network",{action:"send",key:network.key,text:value});
            set("");
          } catch {fail(tr("Не удалось доставить сообщение. Проверьте, кто в сети."))}
          finally {sending(false)}
        }}>
          <input className="ui-input flex-1" maxLength={500} placeholder={tr("Сообщение")} disabled={busy}
            value={value} onChange={e=>set(e.target.value)}/>
          <button aria-label={tr("Отправить")} className="ui-btn-primary" disabled={!value.trim()||busy}><Send size={15}/></button>
        </form>
        {error && <p role="alert" className="text-amber-200 mt-2">{error}</p>}
      </div>
    </div>
  </section>;
}
