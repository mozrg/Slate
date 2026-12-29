import { useState } from "react";
import { ArrowDownToLine, Pause, Upload } from "lucide-react";
import { useText } from "../translate";
import { formatBytes, formatSpeed } from "../utils/format";
import { publishPack, type PackOffer, type PackTransfer } from "../packTransfer";
import { SlateCheckbox, SlateSelect } from "./SlateUI";
import { SlateDialog } from "./Dialog";
import type { Instance } from "../types";

export function PackDetails({offer}:{offer:PackOffer}) {
  const tr = useText();
  return <div className="min-w-0 flex-1">
    <strong className="block truncate">{offer.name}</strong>
    <p className="text-white/60 break-words">Minecraft {offer.mc} · {offer.loader} {offer.version} · {formatBytes(offer.bytes)}</p>
    <p className="text-xs text-white/55">{tr("Моды {0} · Ресурспаки {1} · Шейдеры {2}",offer.mods,offer.resources,offer.shaders)}
      {offer.settings && " · "+tr("Настройки и скрипты")}</p>
  </div>;
}

export function HostPack({roomKey,instance,offer}:{roomKey:string;instance?:Instance;offer?:PackOffer|null}){
  const tr=useText();
  const [dialog,open]=useState(false);
  const [settings,include]=useState(offer?.settings ?? false);
  const [limit,change]=useState(String(offer?.limit ?? 0));
  const [busy,wait]=useState(false);
  const [error,fail]=useState("");
  async function publish(stop=false){
    if (!stop && !instance) return;
    wait(true);fail("");
    try {await publishPack(roomKey,stop?null:instance?.id ?? null,settings,Number(limit)); open(false)}
    catch(e){fail(String(e))}
    finally{wait(false)}
  }
  return <>
    <div className="flex items-center flex-wrap gap-2">
      {offer && <PackDetails offer={offer}/>}
      {instance && <button className="ui-btn" disabled={busy} onClick={()=>open(true)}>
        <Upload size={15}/>{offer?tr("Обновить раздачу"):tr("Поделиться сборкой")}
      </button>}
      {offer && <button className="ui-btn" disabled={busy} onClick={()=>void publish(true)}>{tr("Остановить")}</button>}
    </div>
    {error && !dialog && <p role="alert">{error}</p>}
    {instance && dialog && <SlateDialog title={tr("Поделиться сборкой")} close={()=>{if(!busy)open(false)}}>
      <strong className="block break-words">{instance.name} · {instance.mcVersion}</strong>
      <p className="text-white/65">{tr("Участники сети смогут скачать моды, ресурспаки и шейдеры с вашего компьютера. Миры и личные настройки игры не передаются.")}</p>
      <SlateCheckbox disabled={busy} label={tr("Настройки и скрипты")} checked={settings} onChange={include}/>
      {settings && <p className="animate-slate-enter text-amber-200">{tr("Проверьте config, defaultconfigs, kubejs и scripts. В этих файлах могут быть ключи и личные данные.")}</p>}
      <div className="flex items-center justify-between gap-3">
        {tr("Скорость отдачи")}
        <SlateSelect className="w-40" value={limit} disabled={busy} onChange={change}
          options={[0,1,2,5,10,20].map(v=>({value:String(v),label:v?formatSpeed(v*1048576):tr("Без лимита")}))}/>
      </div>
      {error && <p role="alert" className="break-words">{error}</p>}
      <button className="ui-btn-primary w-full" disabled={busy} onClick={()=>void publish()}>
        {busy?tr("Подготовка файлов…"):tr("Начать раздачу")}
      </button>
    </SlateDialog>}
  </>;
}

export function GuestPack({roomKey,offer,transfer}:{roomKey:string;offer?:PackOffer|null;transfer:PackTransfer}){
  const tr=useText();
  const {job,progress,start,stop}=transfer;
  const [hidden,hide]=useState("");
  const here=job?.key===roomKey?job:undefined;
  const running=here?.phase==="running";
  const same=here?.revision===offer?.revision;
  const finished=here?.phase==="installed" && same;
  const p=progress?.key===roomKey?progress:undefined;
  if(!offer && !here)return null;
  if(!running && !offer && here?.phase==="installed")return null;
  if(offer && hidden===offer.revision && !running)
    return <button className="ui-btn" onClick={()=>hide("")}>{tr("Сборка друга")}</button>;
  return <section className="ui-card space-y-3">
    {offer && <PackDetails offer={offer}/>}
    {running ? <>
      <div role="progressbar" aria-label={tr("Сборка друга")} aria-valuenow={p?.done ?? 0} aria-valuemax={p?.total || 1}
        className="h-1 overflow-hidden rounded-full bg-white/10">
        <div className="h-full bg-[var(--accent)] transition-[width]" style={{width:p?.total?Math.min(100,p.done*100/p.total)+"%":"0%"}}/>
      </div>
      <p className="text-white/60 truncate">{p?.file || tr("Проверка…")}</p>
      {p && <p className="font-mono-num text-xs">{formatBytes(p.done)} / {formatBytes(p.total)} · {formatSpeed(p.speed)}
        {p.speed>0 && " · "+tr("Осталось {0} с",Math.ceil((p.total-p.done)/p.speed))}</p>}
    </> : finished ? <p role="status">{tr("Сборка установлена")}</p> : offer &&
      <p className="text-white/65">{tr("Скачивание напрямую в новую сборку. Моды и скрипты могут выполнять код. Доверяйте только знакомым.")}</p>}
    {here?.error && <p role="alert" className="break-words text-amber-200">{here.error}</p>}
    <div className="flex flex-wrap gap-2">
      {running ? <button className="ui-btn" onClick={()=>void stop(false)}><Pause size={14}/>{tr("Пауза")}</button>
        : offer && !finished && <button className="ui-btn-primary" disabled={job?.phase==="running"} onClick={()=>void start(roomKey,offer)}>
          <ArrowDownToLine size={15}/>{here && same?tr("Продолжить"):tr("Скачать сборку")}
        </button>}
      {here && here.phase!=="installed" ? <button className="ui-btn" onClick={()=>void stop(true)}>{tr("Отменить")}</button>
        : offer && <button className="ui-btn" onClick={()=>hide(offer.revision)}>{tr("Скрыть")}</button>}
    </div>
  </section>;
}
