import React, { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { api } from "../api";
import type { CoopPlayer, CoopStatus, Instance, LanguageCode } from "../types";
import type { LocaleStrings } from "../i18n";
import { SlateCheckbox, SlateNumberStepper, SlateSegmented } from "./SlateUI";
import { formatBytes } from "../utils/format";
import { btn, card, field, Friends, primary } from "./Friends";
import { guides } from "./coopGuides";

interface Props {
  lang: LanguageCode;
  t: LocaleStrings;
  status: CoopStatus;
  detectedLanPort: number | null;
  activeInstance: Instance | null;
  playerName: string;
  launch: (i: Instance, address: string) => void;
  imported: (i: Instance) => void;
  onStatusChanged: (st: CoopStatus) => void;
}
interface Match { name: string; count: number; changes: string[] }
type Tab = "room" | "friends" | "packs" | "help";

const exchange = <T,>(instanceId: string, action: string, code?: string) => invoke<T>("exchange", { instanceId, action, code,required:JSON.parse(localStorage.getItem("required:"+instanceId)||"[]") });
const minutes = (from: number) => {
  const m = Math.max(0, Math.floor((Date.now() / 1000 - from) / 60));
  return m < 1 ? "только что" : m < 60 ? `${m} мин` : `${Math.floor(m / 60)} ч ${m % 60} мин`;
};
const quality = (p: CoopPlayer) =>
  p.ping === null ? "" : `${p.ping} мс · ${p.ping<80?"отлично":p.ping<160?"нормально":"высокая задержка"} · ${p.direct ? "напрямую" : "через ретранслятор"}`;

export const CoopView: React.FC<Props> = ({ t, lang, status, detectedLanPort, activeInstance, playerName, launch, imported, onStatusChanged }) => {
  const [tab, setTab] = useState<Tab>("room");
  type SavedRoom={name:string,id:string,places:number,approval:boolean}
  const [rooms,saveRooms]=useState<SavedRoom[]>(()=>JSON.parse(localStorage.getItem("slate.rooms")||"[]"))
  const [permanent,keep]=useState(false)
  const [preview,review]=useState<{code:string,pack?:string,warning:string}>()
  const [port, setPort] = useState(detectedLanPort ?? 25565);
  const [roomName, setRoomName] = useState(activeInstance?.name ?? "Slate World");
  const [places, setPlaces] = useState(8);
  const [approval, setApproval] = useState(false);
  const [code, setCode] = useState("");
  const [savedInvites,remember]=useState<{name:string,code:string}[]>(()=>JSON.parse(localStorage.getItem("roomInvites")||"[]"))
  function saveInvites(next:typeof savedInvites){
    remember(next);localStorage.setItem("roomInvites",JSON.stringify(next))
  }
  const [packCode, setPackCode] = useState("");
  const [match, setMatch] = useState<Match | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, tell] = useState("");

  useEffect(() => { if (detectedLanPort) setPort(detectedLanPort); }, [detectedLanPort]);
  useEffect(() => {
    const take = () => {
      const value = sessionStorage.getItem("slate.invitation");
      if (!value) return;
      sessionStorage.removeItem("slate.invitation");
      const incoming=JSON.parse(value).code;setCode(incoming);if(status.mode!=="host"&&status.mode!=="guest")join(incoming);
      setTab("room");
    };
    take();
    window.addEventListener("slate-invitation", take);
    return () => window.removeEventListener("slate-invitation", take);
  }, [status.mode,activeInstance?.id,playerName]);
  // A guest sees right away how their pack differs from the host's.
  useEffect(() => {
    setMatch(null);
    if (status.mode !== "guest" || !status.pack || !activeInstance) return;
    let current = true;
    exchange<Match>(activeInstance.id, "compare", status.pack)
      .then(m => { if (current) setMatch(m); }).catch(() => {});
    return () => { current = false; };
  }, [status.mode, status.pack, activeInstance?.id]);

  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    tell("");
    try { await task(); } catch (e) { tell(String(e)); } finally { setBusy(false); }
  };
  const copy = (text: string, done: string) => run(async () => { await navigator.clipboard.writeText(text); tell(done); });
  const host = () => run(async () => {
    // Without a pack code the room still works, guests just get no comparison.
    const pack = activeInstance ? await exchange<string>(activeInstance.id, "copy").catch(() => null) : null;
    const room={name:roomName,id:rooms.find(r=>r.name===roomName)?.id??crypto.randomUUID(),places,approval}
    onStatusChanged(await api.coopStartHost(port, roomName, playerName, places, approval, pack,permanent?room.id:undefined));
    if(permanent){const next=[room,...rooms.filter(r=>r.id!==room.id)];localStorage.setItem("slate.rooms",JSON.stringify(next));saveRooms(next)}
  });
  const join = (value: string) => {
    setTab("room");
    setCode(value);review(undefined)
    void run(async () => {
      let pack:string|null=null
      try{
        pack=await invoke<string|null>("room_preview",{code:value})
        if(!activeInstance||!pack){review({code:value,warning:"У комнаты или игрока нет данных о сборке."});return}
        const diff=await exchange<Match>(activeInstance.id,"compare",pack)
        if(diff.changes.length){review({code:value,pack,warning:diff.changes.join("\n")});return}
      }catch{review({code:value,warning:"Проверка недоступна. Убедитесь, что версии игры и моды совпадают."});return}
      onStatusChanged(await api.coopJoinRoom(value.trim(),playerName))
    });
  };
  const player = (id: number, accept: boolean) => run(async () => { await invoke("coop_player", { id, accept }); });

  const hosting = status.mode === "host";
  const active = hosting || status.mode === "guest";
  const players = status.players ?? [];
  const waiting = players.some(p => p.pending);
  const me = players.find(p => !p.host && p.name === playerName);
  const guide = guides[lang];

  return (
    <div className="h-full overflow-y-auto px-8 py-6 animate-page-enter">
      <div className="max-w-[900px] mx-auto space-y-4 pb-8 text-[13px] text-[#ededed]">
        <div>
          <h1 className="text-[28px] font-medium">{t.coop.title}</h1>
          <p className="text-[#a1a1a6]">{t.coop.subtitle}</p>
        </div>
        <SlateSegmented<Tab> value={tab} onChange={setTab} options={[
          { value: "room", label: active ? `Комната · ${players.filter(p => !p.pending).length}` : "Играть" },
          { value: "friends", label: "Друзья" },
          { value: "packs", label: "Сборки" },
          { value: "help", label: "Помощь" },
        ]} />

        {tab === "room" && !active && <>
          {detectedLanPort !== null && <section className="rounded-[14px] border border-[#4cc38a]/40 bg-[#4cc38a]/5 p-4 flex items-center gap-3">
            <span className="mr-auto">Мир открыт для сети, порт <b className="font-mono-num">{detectedLanPort}</b></span>
            <button className={primary} disabled={busy} onClick={host}>Открыть комнату</button>
          </section>}
          <div className="grid gap-4 md:grid-cols-2">
            <section className={card}>
              <strong>{t.coop.hostTitle}</strong>
              {rooms.map(r=><div key={r.id} className="flex items-center gap-2"><button className={btn} onClick={()=>{keep(true);setRoomName(r.name);setPlaces(r.places);setApproval(r.approval)}}>{r.name} · {r.places}</button><button onClick={()=>{const next=rooms.filter(x=>x.id!==r.id);saveRooms(next);localStorage.setItem("slate.rooms",JSON.stringify(next))}}>Забыть</button></div>)}
              <SlateCheckbox checked={permanent} onChange={keep} label="Постоянная комната · сохранить адрес и настройки"/>
              <p className="text-white/60">Сначала в игре: Esc → Открыть для сети. Порт подставится сам.</p>
              <SlateNumberStepper value={port} min={1} max={65535} step={1} onChange={setPort} />
              <input className={field} value={roomName} maxLength={48} onChange={e => setRoomName(e.target.value)} />
              <div className="flex items-center gap-3"><span className="mr-auto">Мест вместе с вами</span>
                <SlateNumberStepper value={places} min={2} max={16} step={1} onChange={setPlaces} /></div>
              <SlateCheckbox checked={approval} onChange={setApproval} label="Подтверждать вход игроков" />
              <button className={primary + " w-full"} disabled={busy} onClick={host}>Открыть доступ друзьям</button>
            </section>
            <section className={card}>
              <strong>{t.coop.joinTitle}</strong>
              {savedInvites.map(invite=><div key={invite.code} className="flex items-center gap-2">
                <button className={btn} disabled={busy} onClick={()=>join(invite.code)}>{invite.name}</button>
                <button onClick={()=>saveInvites(savedInvites.filter(i=>i.code!==invite.code))}>Забыть</button>
              </div>)}
              {preview&&preview.code===code&&<div className="space-y-2"><strong>Проверка совместимости</strong><p className="max-h-40 overflow-auto whitespace-pre-line text-orange-200">{preview.warning}</p>
              <button disabled={busy} className={btn} onClick={()=>run(async()=>onStatusChanged(await api.coopJoinRoom(code,playerName)))}>Войти всё равно</button>
              {preview.pack&&activeInstance&&<button disabled={busy} className={btn} onClick={()=>{setPackCode(preview.pack!);setMatch(null);setTab("packs")}}>Сравнить и установить отдельно</button>}</div>}
              <p className="text-white/60">Вставьте код приглашения или зайдите к другу из раздела «Друзья».</p>
              <textarea className={field + " h-28"} placeholder="SLATE-…" value={code} onChange={e => setCode(e.target.value)} />
              <button className={primary + " w-full"} disabled={busy || !code.trim()}
                onClick={() => join(code.trim().split(/\s+/)[0])}>{busy ? "Подключаемся…" : "Подключиться"}</button>
            </section>
          </div>
        </>}

        {tab === "room" && active && <>
          <section className={card}>
            <div className="flex items-center gap-3 flex-wrap">
              <div className="mr-auto">
                <h2 className="text-[20px] font-medium">{status.roomName}</h2>
                <span className="text-[#4cc38a]">{hosting ? t.coop.activeHost : t.coop.activeGuest}</span>
              </div>
              {!hosting&&status.inviteCode&&!savedInvites.some(i=>i.code===status.inviteCode)&&<button className={btn} onClick={()=>saveInvites([{name:status.roomName||"Slate",code:status.inviteCode!},...savedInvites])}>Запомнить комнату</button>}
              {hosting && status.inviteCode && <button className={primary} onClick={() => copy(status.inviteCode!, "Приглашение скопировано")}>Скопировать приглашение</button>}
              {!hosting && status.localPort && activeInstance && !activeInstance.isRunning &&
                <button className={primary} disabled={me?.pending} onClick={() => launch(activeInstance, "127.0.0.1:" + status.localPort)}>Войти в мир</button>}
              <button className={btn} disabled={busy} onClick={() => run(async () => onStatusChanged(await api.coopStop()))}>{t.coop.stopSession}</button>
            </div>
            {!hosting && <p className="text-white/70">{me?.pending
              ? "Ждём, пока хозяин разрешит вход…"
              : <>Адрес в Minecraft: <b className="font-mono-num text-[#4cc38a]">127.0.0.1:{status.localPort}</b></>}</p>}
            <p className="font-mono-num text-white/60">
              ↑ {formatBytes(status.uploadSpeed ?? 0)}/с · ↓ {formatBytes(status.downloadSpeed ?? 0)}/с · всего {formatBytes(status.bytesSent + status.bytesReceived)}
            </p>
          </section>
          <section className={card}>
            <strong>Игроки {players.filter(p => !p.pending).length} из {status.maxPlayers}{waiting && hosting ? " · есть запросы на вход" : ""}</strong>
            {players.map(p => <div key={p.id} className="flex items-center gap-3 flex-wrap">
              <span className="size-8 rounded-lg bg-[#4cc38a]/15 text-[#4cc38a] grid place-items-center font-medium">{p.name.slice(0, 1).toUpperCase()}</span>
              <div className="mr-auto">
                <b>{p.name}</b> <span className="text-white/50">{p.host ? "хозяин" : p.pending ? "ждёт подтверждения" : "гость"}</span>
                <div className="text-[12px] text-white/50">{minutes(p.joinedAt)}{quality(p) && " · " + quality(p)}</div>
              </div>
              {hosting && p.pending && <button className={primary} onClick={() => player(p.id, true)}>Впустить</button>}
              {hosting && !p.host && <button className={btn} onClick={() => player(p.id, false)}>{p.pending ? "Отклонить" : "Отключить"}</button>}
            </div>)}
          </section>
          {match && match.changes.length > 0 && <section className={card + " border-amber-400/40"}>
            <strong>Ваша сборка отличается от сборки хозяина</strong>
            <ul className="max-h-40 overflow-auto text-white/70">{match.changes.map(c => <li key={c}>{c}</li>)}</ul>
            <button className={primary} disabled={busy || !activeInstance}
              onClick={() => run(async () => imported(await exchange<Instance>(activeInstance!.id, "import", status.pack!)))}>
              Установить как у хозяина отдельной сборкой
            </button>
          </section>}
        </>}

        {tab === "friends" && <Friends hosting={hosting} canJoin={!active && !busy} join={join} />}

        {tab === "packs" && (activeInstance ? <section className={card}>
          <strong>{activeInstance.name}</strong>
          <p className="text-white/60">Код сборки содержит версию, загрузчик и моды с Modrinth. Для остальных модов используйте экспорт .mrpack. Устанавливайте сборки только от знакомых.</p>
          <button className={btn} disabled={busy} onClick={() => run(async () => {
            await navigator.clipboard.writeText(await exchange<string>(activeInstance.id, "copy"));
            tell("Код сборки скопирован");
          })}>Скопировать код сборки</button>
          <button disabled={busy} className={btn} onClick={()=>run(async()=>{
            const token=await invoke<string>("social",{action:"share",code:await exchange<string>(activeInstance.id,"copy")})
            await navigator.clipboard.writeText(token);tell("Код "+token+" скопирован · для друзей, пока вы в сети, до 30 минут. Новый код заменяет прежний.")
          })}>Короткий код для друзей</button>
          <textarea className={field + " h-20"} placeholder="Код сборки SLATE-PACK-…" value={packCode}
            onChange={e => { setPackCode(e.target.value); setMatch(null); }} />
          <div className="flex gap-2 flex-wrap">
            <button className={btn} disabled={busy || !packCode.trim()} onClick={() => run(async () => {const full=packCode.trim().length===10?await invoke<string>("social",{action:"resolve",code:packCode.trim()}):packCode.trim();setPackCode(full);setMatch(await exchange<Match>(activeInstance.id,"compare",full))})}>Сравнить</button>
            {match && <button className={primary} disabled={busy} onClick={() => run(async () => imported(await exchange<Instance>(activeInstance.id, "import", packCode.trim())))}>
              Создать сборку «{match.name}» ({match.count})
            </button>}
          </div>
          {match && <ul className="text-white/70">{match.changes.length ? match.changes.map(c => <li key={c}>{c}</li>) : <li>Различий нет</li>}</ul>}
        </section> : <p className="text-white/60">Сначала создайте сборку.</p>)}

        {tab === "help" && <section className={card}>
          <ol className="list-decimal pl-5 space-y-2 text-white/70">{guide.slice(0, 6).map(line => <li key={line}>{line}</li>)}</ol>
          <p className="text-white/60">{guide[6]}</p>
        </section>}

        {message && <p role="status" className="text-white/80 break-all">{message}</p>}
      </div>
    </div>
  );
};
