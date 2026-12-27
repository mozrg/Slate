import {listen} from "@tauri-apps/api/event"
import {isTauri} from "../api"
import {menu,Skeleton,useSession,useScroll} from "./WorkspaceUI"
import {ModList} from "./ModList"
import {Cover} from "./Cover"
import {GripVertical} from "lucide-react"
import { Minimize2 } from "lucide-react";
import {invoke} from "@tauri-apps/api/core";
import { InstanceTools } from "./InstanceTools";
import React, { useRef, useState } from "react";
import {
  Compass,
  Copy,
  FolderOpen,
  Link2,
  Package,
  Play,
  Plus,
  Settings2,
  Square,
  Trash2,
  Upload,
} from "lucide-react";
import { api } from "../api";
import type {
  ContentKind,
  DownloadProgressEvent,
  InstalledMod,
  Instance,
  JavaRuntime,
  PublicAccount,
} from "../types";
import type { LocaleStrings } from "../i18n";
import { InstanceDiorama, PlayerHead } from "./SlateVisuals";
import { SlateSegmented, SlateSpinner, SlateSwitch } from "./SlateUI";
import {
  formatBytes,
  formatPlaytime,
  formatShortDate,
  formatSpeed,
  loaderDisplayName,
  loaderDotColor,
} from "../utils/format";

interface InstancesViewProps {
  onReorder:(ids:string[])=>void;
  t: LocaleStrings;
  lang: string;
  instances: Instance[];
  activeInstance: Instance | null;
  activeAccount: PublicAccount | null;
  javaRuntimes: JavaRuntime[];
  preparingId: string | null;
  activeDownload: DownloadProgressEvent | null;
  onSelectInstance: (id: string) => void;
  onLaunch: (instance: Instance, server?: string, mode?: string) => void;
  onStop: (instanceId: string) => void;
  onOpenCreate: () => void;
  onOpenUrlImport: () => void;
  onImportFile: () => void;
  onOpenEdit: (instance: Instance) => void;
  onDuplicate: (instance: Instance) => void;
  onDelete: (instance: Instance) => void;
  onOpenBrowse: () => void;
  onModsChanged: () => void;
}

export const InstancesView: React.FC<InstancesViewProps> = ({
  t,onReorder,
  lang,
  instances,
  activeInstance,
  activeAccount,
  javaRuntimes,
  preparingId,
  activeDownload,
  onSelectInstance,
  onLaunch,
  onStop,
  onOpenCreate,
  onOpenUrlImport,
  onImportFile,
  onOpenEdit,
  onDuplicate,
  onDelete,
  onOpenBrowse,
  onModsChanged,
}) => {
  const [preview,setPreview]=useState<{title:string,url:string}|null>(null);
  async function showShader(item: InstalledMod){
    const request=generation.current;
    try{
      let url=await invoke<string|null>("maintenance",{instanceId:activeInstance?.id,action:"shader",name:item.fileName});
      if(!url&&item.source==="modrinth"&&item.projectId){
        const res=await fetch("https://api.modrinth.com/v2/project/"+encodeURIComponent(item.projectId));
        if(res.ok)url=(await res.json()).gallery?.[0]?.url;
      }
      if(request===generation.current)setPreview({title:item.name,url:url||item.iconUrl||""});
    }catch(e){if(request===generation.current)setFileError(String(e))}
  }
  const [revision, refreshFiles] = useState(0);
  const [contentKind, setContentKind] = useSession<ContentKind>("contentKind","mod");
  const cache=useRef(new Map<string, {items: InstalledMod[], count:number, at:number}>());
  const cacheKey=activeInstance?.id+":"+contentKind;
  const [,redraw]=useState(0);
  const contentItems=cache.current.get(cacheKey)?.items??[];
  const [loadingContent, setLoadingContent] = useState(true);

  const [busyFiles, setBusyFiles] = useState(new Map<string, boolean>());
  const [fileError, setFileError] = useState("");
  const generation = useRef(0);

  const page=useScroll("instances:"+activeInstance?.id,!loadingContent)
  const ordered=instances
  function move(id:string,target:string){
    const ids=ordered.map(i=>i.id),at=ids.indexOf(target)
    if(at<0||id===target)return
    ids.splice(ids.indexOf(id),1);ids.splice(at,0,id);onReorder(ids);localStorage.setItem("instanceOrder",JSON.stringify(ids))
  }
  React.useLayoutEffect(() => {
    const current=++generation.current;
    setPreview(null);setBusyFiles(new Map());setFileError("");
    if(!activeInstance)return;
    const saved=cache.current.get(cacheKey);
    setLoadingContent(!saved);
    if(saved && saved.count===activeInstance.modCount && Date.now()-saved.at<30000)return;
    api.listInstalledContent(activeInstance.id,contentKind)
      .then(items=>{
        if(current!==generation.current)return;
        const prior=new Map(saved?.items.map(m=>[m.fileName,m]))
        items=items.sort((a,b)=>a.name.localeCompare(b.name)).map(m=>{const old=prior.get(m.fileName);return old&&JSON.stringify(m)===JSON.stringify(old)?old:m})
        cache.current.set(cacheKey,{items,count:activeInstance.modCount,at:Date.now()});
        redraw(v=>v+1);
      }).catch(e=>{if(current===generation.current)setFileError(String(e))})
      .finally(()=>{if(current===generation.current)setLoadingContent(false)});
    return ()=>{generation.current++};
  },[cacheKey,activeInstance?.modCount,revision]);
  React.useEffect(()=>{
    if(!isTauri()||!activeInstance||contentKind!=="mod")return
    const id=activeInstance.id
    let disposed=false
    const off=listen<{id:string,names:string[]|null,items:InstalledMod[]}>("mod-delta",({payload})=>{
      const saved=cache.current.get(cacheKey)
      if(disposed||payload.id!==id||!saved)return
      const prior=new Map(saved.items.map(m=>[m.fileName,m]))
      const names=new Set(payload.names)
      const all=payload.names?saved.items.filter(m=>!names.has(m.fileName)):[]
      for(const row of payload.items){
        const old=prior.get(row.fileName)
        all.push(old&&JSON.stringify(old)===JSON.stringify(row)?old:row)
      }
      const next=all.sort((a,b)=>a.name.localeCompare(b.name))
      if(next.length===saved.items.length&&next.every((m,i)=>saved.items[i]===m))return
      saved.items=next;saved.at=Date.now();saved.count=next.length;redraw(v=>v+1)
    })
    const errors=listen<string>("mod-watch-error",e=>{if(!disposed)setFileError(e.payload)})
    off.then(()=>{if(!disposed)return invoke("observe_mods",{instanceId:id})}).catch(e=>setFileError(String(e)))
    return ()=>{disposed=true;const saved=cache.current.get(cacheKey);if(saved)saved.at=0;void off.then(f=>f());void errors.then(f=>f());void invoke("observe_mods",{instanceId:null})}
  },[cacheKey])
  function setContentItems(change:(prev:InstalledMod[])=>InstalledMod[]){
    const saved=cache.current.get(cacheKey);
    if(saved){saved.items=change(saved.items);redraw(v=>v+1)}
  }

  const changeFile = async (item: InstalledMod, remove = false) => {
    if (!activeInstance || busyFiles.has(item.fileName)) return;
    const current = generation.current;
    const name = item.fileName;
    const snapshot=cache.current.get(cacheKey);
    if(snapshot)snapshot.at=0;
    setFileError("");
    setBusyFiles(prev => new Map(prev).set(name, remove ? item.enabled : !item.enabled));
    try {
      if (remove) {
        await api.deleteInstalledContent(activeInstance.id, contentKind, name);
        if (current === generation.current) setContentItems(prev => prev.filter(row => row !== item));
        onModsChanged();
      } else {
        const fileName = await api.toggleInstalledContent(activeInstance.id, contentKind, name);
        if (current === generation.current) {
          if (snapshot) snapshot.at = Date.now();
          setContentItems(prev => prev.map(row => row === item
            ? { ...row, fileName, enabled: !row.enabled } : row));
        }
      }
    } catch (err) {
      if (current === generation.current) setFileError(String(err));
    } finally {
      if (current === generation.current) setBusyFiles(prev => {
        const next = new Map(prev);
        next.delete(name);
        return next;
      });
    }
  };

  const matchedJavaLabel = (inst: Instance): string => {
    if (inst.javaPath) {
      const found = javaRuntimes.find(
        (j) => j.path.toLowerCase() === inst.javaPath?.toLowerCase()
      );
      return found ? `Java ${found.majorVersion}` : t.instances.customJavaLabel;
    }
    const parts = inst.mcVersion.split(".").map((n) => parseInt(n, 10));
    const major = parts[0] ?? 1;
    const minor = parts[1] ?? 0;
    const patch = parts[2] ?? 0;
    const req =
      major >= 26
        ? 25
        : minor >= 21 || (minor === 20 && patch >= 5)
          ? 21
          : minor >= 17
            ? 17
            : 8;
    const found = javaRuntimes.find((j) => j.majorVersion === req);
    return found ? `Java ${found.majorVersion}` : `${t.instances.autoJava} (${req})`;
  };

  const isPreparingActive =
    activeInstance !== null && preparingId === activeInstance.id;
  const activeInstDownload =
    activeDownload &&
    !activeDownload.done &&
    activeInstance &&
    activeDownload.instanceId === activeInstance.id
      ? activeDownload
      : null;

  const progressPct =
    activeInstDownload && activeInstDownload.totalFiles > 0
      ? Math.min(
          100,
          Math.round(
            (activeInstDownload.completedFiles / activeInstDownload.totalFiles) *
              100
          )
        )
      : 0;

  return (
    <div ref={page} className="h-full overflow-y-auto px-8 py-6 animate-page-enter">
      <div className="max-w-[1360px] mx-auto flex flex-col gap-6">
        {/* Page header */}
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <h1 className="text-[28px] leading-[1.15] font-medium text-[#ededed] tracking-[-0.015em]">
            {t.instances.title}
          </h1>
          <div className="flex items-center gap-2">
            {activeInstance&&<button className="h-9 px-3 rounded-[8px] bg-[#19191b] hover:bg-[#232325] border border-white/10 text-[13px] text-[#a1a1a6] hover:text-white flex items-center gap-2 cursor-pointer" onClick={()=>window.dispatchEvent(new Event("mini"))}><Minimize2 size={14}/>Мини</button>}
            <button
              type="button"
              onClick={onImportFile}
              className="h-9 px-3 rounded-[8px] bg-[#19191b] hover:bg-[#232325] border border-[rgba(237,237,237,0.08)] text-[13px] text-[#a1a1a6] hover:text-[#ededed] flex items-center gap-2 t-fast active:scale-[0.98] cursor-pointer"
            >
              <Upload size={14} strokeWidth={1.5} />
              <span>{t.instances.importFile}</span>
            </button>
            <button
              type="button"
              onClick={onOpenCreate}
              className="h-9 px-3.5 rounded-[8px] bg-[#232325] hover:bg-[#2a2a2d] border border-[rgba(237,237,237,0.1)] btn-secondary-highlight text-[13px] font-medium text-[#ededed] flex items-center gap-2 t-fast active:scale-[0.98] cursor-pointer"
            >
              <Plus size={15} strokeWidth={1.5} />
              <span>{t.instances.newInstance}</span>
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 rounded-lg border border-dashed border-white/15 px-4 py-2 text-[13px] text-[#a1a1a6]">
          <button type="button" onClick={onImportFile} className="flex items-center gap-2 hover:text-white cursor-pointer"><Upload size={15} />{t.import.dropHintInline}</button>
          <button type="button" onClick={onOpenUrlImport} className="flex items-center gap-2 px-2 py-1 hover:text-white cursor-pointer">
            <Link2 size={14} />{t.import.addByUrl}
          </button>
        </div>

        {/* Empty state when no instances exist */}
        {instances.length === 0 || !activeInstance ? (
          <div className="rounded-[16px] bg-[#19191b] border border-[rgba(237,237,237,0.08)] p-10 flex items-center justify-between gap-8 animate-slate-enter">
            <div className="max-w-[460px] flex flex-col gap-3">
              <h2 className="text-[20px] font-medium text-[#ededed]">
                {t.instances.noInstancesTitle}
              </h2>
              <p className="text-[14px] text-[#a1a1a6] leading-6">
                {t.instances.noInstancesHint}
              </p>
              <div className="pt-2 flex items-center gap-2.5 flex-wrap">
                <button
                  type="button"
                  onClick={onOpenCreate}
                  className="h-10 px-4 rounded-[8px] bg-[#ededed] hover:bg-white text-[#141415] text-[14px] font-medium flex items-center gap-2 t-fast active:scale-[0.98] cursor-pointer"
                >
                  <Plus size={16} strokeWidth={1.75} />
                  <span>{t.instances.newInstance}</span>
                </button>
                <button
                  type="button"
                  onClick={onImportFile}
                  className="h-10 px-4 rounded-[8px] bg-[#232325] hover:bg-[#2a2a2d] border border-[rgba(237,237,237,0.1)] text-[#ededed] text-[14px] flex items-center gap-2 t-fast active:scale-[0.98] cursor-pointer"
                >
                  <Upload size={15} strokeWidth={1.5} />
                  <span>{t.instances.importFile}</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenBrowse}
                  className="h-10 px-4 rounded-[8px] bg-transparent hover:bg-[#232325] border border-[rgba(237,237,237,0.08)] text-[#a1a1a6] hover:text-[#ededed] text-[14px] flex items-center gap-2 t-fast cursor-pointer"
                >
                  <Compass size={16} strokeWidth={1.5} />
                  <span>{t.instances.browseModsForInstance}</span>
                </button>
              </div>
            </div>
            <InstanceDiorama loader="fabric" isRunning={false} />
          </div>
        ) : (
          <>
            {/* Active Instance Spotlight Panel */}
            <section
              className="rounded-[16px] bg-[#19191b] border border-[rgba(237,237,237,0.08)] overflow-hidden animate-slate-enter"
            >
              <div className="p-6 flex max-lg:flex-col max-lg:items-stretch items-center justify-between gap-6">
                <div className="flex-1 min-w-0 flex flex-col gap-5">
                  {/* Meta status line */}
                  <div className="flex items-center gap-2.5 text-[12px] font-mono-num">
                    <span
                      className="w-2 h-2 rounded-full shrink-0 t-smooth"
                      style={{
                        backgroundColor: activeInstance.isRunning
                          ? "#4cc38a"
                          : activeInstance.accentColor ||
                            loaderDotColor(activeInstance.loader),
                      }}
                    />
                    <span className="text-[#ededed]">
                      {loaderDisplayName(activeInstance.loader)}
                      {activeInstance.loaderVersion
                        ? ` ${activeInstance.loaderVersion}`
                        : ""}
                    </span>
                    <span className="text-[#85858b]">·</span>
                    <span className="text-[#a1a1a6]">
                      Minecraft {activeInstance.mcVersion}
                    </span>
                    <span className="text-[#85858b]">·</span>
                    <span
                      className={
                        activeInstance.isRunning
                          ? "text-[#4cc38a]"
                          : isPreparingActive
                            ? "text-[#d9a05b]"
                            : "text-[#85858b]"
                      }
                    >
                      {activeInstance.isRunning
                        ? t.common.running
                        : isPreparingActive
                          ? t.common.preparing
                          : t.common.idle}
                    </span>
                  </div>

                  {/* Instance title + optional custom icon & notes */}
                  <div className="flex items-center gap-3.5 min-w-0">
                    {activeInstance.iconDataUrl && (
                      <img
                        src={activeInstance.iconDataUrl}
                        alt=""
                        className="instance-icon w-11 h-11 rounded-[10px] object-cover border border-[rgba(237,237,237,0.12)] bg-[#141415] shrink-0"
                      />
                    )}
                    <div className="min-w-0">
                      <h2 className="text-[28px] leading-[1.1] font-medium text-[#ededed] tracking-[-0.015em] truncate">
                        {activeInstance.name}
                      </h2>
                      {activeInstance.notes && (
                        <p className="text-[13px] text-[#a1a1a6] truncate mt-1">
                          {activeInstance.notes}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Quiet numeric stats strip */}
                  <div className="grid grid-cols-4 gap-4 max-w-[600px]">
                    <div className="flex flex-col gap-1">
                      <span className="text-[12px] text-[#85858b]">
                        {t.instances.modsCount}
                      </span>
                      <span className="text-[18px] leading-6 font-medium font-mono-num text-[#ededed]">
                        {cache.current.get(activeInstance.id+":mod")?.items.length??activeInstance.modCount}
                      </span>
                    </div>
                    <div className="flex flex-col gap-1">
                      <span className="text-[12px] text-[#85858b]">
                        {t.instances.memory}
                      </span>
                      <span className="text-[18px] leading-6 font-medium font-mono-num text-[#ededed]">
                        {activeInstance.memoryMb} {t.common.mb}
                      </span>
                    </div>
                    <div className="flex flex-col gap-1">
                      <span className="text-[12px] text-[#85858b]">
                        {t.instances.javaRuntime}
                      </span>
                      <span className="text-[18px] leading-6 font-medium font-mono-num text-[#ededed]">
                        {matchedJavaLabel(activeInstance)}
                      </span>
                    </div>
                    <div className="flex flex-col gap-1">
                      <span className="text-[12px] text-[#85858b]">
                        {t.instances.playtime}
                      </span>
                      <span className="text-[18px] leading-6 font-medium font-mono-num text-[#ededed]">
                        {activeInstance.playTimeSecs > 0
                          ? formatPlaytime(activeInstance.playTimeSecs, lang)
                          : "—"}
                      </span>
                    </div>
                  </div>

                  {/* Actions row */}
                  <div className="flex items-center flex-wrap gap-2.5 pt-1">
                    {activeInstance.isRunning ? (
                      <button
                        type="button"
                        onClick={() => onStop(activeInstance.id)}
                        className="h-10 px-5 rounded-[8px] bg-[#e5484d] hover:bg-[#ed555a] text-white text-[14px] font-medium flex items-center gap-2 t-fast active:scale-[0.97] cursor-pointer"
                      >
                        <Square size={14} strokeWidth={1.75} />
                        <span>{t.instances.stop}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isPreparingActive}
                        onClick={() => onLaunch(activeInstance)}
                        className="h-10 px-5 rounded-[8px] bg-[#ededed] hover:bg-white disabled:opacity-65 text-[#141415] text-[14px] font-medium flex items-center gap-2.5 t-fast active:scale-[0.97] cursor-pointer"
                      >
                        {isPreparingActive ? (
                          <SlateSpinner size={15} className="text-[#141415]" />
                        ) : (
                          <Play size={15} strokeWidth={2} className="fill-current" />
                        )}
                        <span>
                          {isPreparingActive
                            ? t.common.preparing
                            : t.instances.play}
                        </span>
                        {!isPreparingActive && (
                          <kbd className="font-mono-num text-[11px] px-1.5 py-0.5 rounded-[4px] bg-[#141415]/10 text-[#141415]/70">
                            Enter
                          </kbd>
                        )}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={onOpenBrowse}
                      className="h-10 px-3.5 rounded-[8px] bg-[#232325] hover:bg-[#2a2a2d] border border-[rgba(237,237,237,0.1)] btn-secondary-highlight text-[13px] text-[#ededed] flex items-center gap-2 t-fast active:scale-[0.98] cursor-pointer"
                    >
                      <Compass
                        size={15}
                        strokeWidth={1.5}
                        className="text-[#a1a1a6]"
                      />
                      <span>{t.instances.browseModsForInstance}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenEdit(activeInstance)}
                      className="h-10 px-3.5 rounded-[8px] bg-[#232325] hover:bg-[#2a2a2d] border border-[rgba(237,237,237,0.08)] text-[13px] text-[#a1a1a6] hover:text-[#ededed] flex items-center gap-2 t-fast active:scale-[0.98] cursor-pointer"
                    >
                      <Settings2 size={15} strokeWidth={1.5} />
                      <span>{t.instances.configure}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        api.openFolder(`instance:${activeInstance.id}`)
                      }
                      className="h-10 px-3 rounded-[8px] bg-transparent hover:bg-[#232325] border border-[rgba(237,237,237,0.08)] text-[13px] text-[#a1a1a6] hover:text-[#ededed] flex items-center gap-2 t-fast active:scale-[0.98] cursor-pointer"
                    >
                      <FolderOpen size={15} strokeWidth={1.5} />
                      <span>{t.common.openFolder}</span>
                    </button>
                  </div>
                </div>

                {/* Right Material Moment */}
                <div className="flex flex-col max-lg:flex-row items-end justify-between self-stretch shrink-0 gap-2">
                  <Cover key={activeInstance.id} id={activeInstance.id}><InstanceDiorama
                    loader={activeInstance.loader}
                    isRunning={activeInstance.isRunning}
                    accentColor={activeInstance.accentColor}
                  /></Cover>
                  {activeAccount && (
                    <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-[8px] bg-[#141415] border border-[rgba(237,237,237,0.08)]">
                      <PlayerHead
                        username={activeAccount.username}
                        skinUrl={activeAccount.skinUrl}
                        skinDataUrl={activeAccount.skinDataUrl}
                        size={20}
                      />
                      <span className="text-[12px] text-[#ededed]">
                        {activeAccount.username}
                      </span>
                      <span className="font-mono-num text-[11px] text-[#85858b]">
                        {activeAccount.kind === "microsoft"
                          ? t.common.microsoft
                          : t.common.offline}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Docked telemetry progress bar during downloads */}
              {activeInstDownload && (
                <div className="border-t border-[rgba(237,237,237,0.08)] bg-[#141415]/70 px-6 py-3 flex flex-col gap-2 animate-slate-enter">
                  <div className="flex items-center justify-between text-[12px] font-mono-num">
                    <span className="text-[#ededed]">
                      {activeInstDownload.stage}
                    </span>
                    <div className="flex items-center gap-3 text-[#a1a1a6]">
                      <span>
                        {activeInstDownload.completedFiles} /{" "}
                        {activeInstDownload.totalFiles} {t.common.files}
                      </span>
                      {activeInstDownload.speedBytesPerSec > 0 && (
                        <span>
                          {formatSpeed(activeInstDownload.speedBytesPerSec)}
                        </span>
                      )}
                      {activeInstDownload.activeThreads > 0 && (
                        <span className="text-[#85858b]">
                          {activeInstDownload.activeThreads} {t.common.threads}
                        </span>
                      )}
                      <span className="text-[#4cc38a]">{progressPct}%</span>
                    </div>
                  </div>
                  <div className="h-1 w-full rounded-full bg-[#232325] overflow-hidden">
                    <div
                      className="h-full bg-[#4cc38a]"
                      style={{
                        width: `${Math.max(4, progressPct)}%`,
                        transition: "width 180ms cubic-bezier(0.22, 1, 0.36, 1)",
                      }}
                    />
                  </div>
                </div>
              )}
            </section>

            <InstanceTools key={`tools:${activeInstance.id}`} instance={activeInstance}
              disabled={activeInstance.isRunning || isPreparingActive} launch={onLaunch}
              changed={() => { const saved=cache.current.get(activeInstance.id+":mod");if(saved)saved.at=0;refreshFiles(v => v + 1); onModsChanged(); }} />

            {/* Asymmetric two-column layout */}
            <div className="grid grid-cols-1 lg:grid-cols-[1.15fr_1fr] gap-6 items-start">
              {/* All instances list */}
              <div className="rounded-[14px] bg-[#19191b] border border-[rgba(237,237,237,0.08)] p-5 flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-[14px] font-medium text-[#ededed]">
                    {t.instances.allInstances}
                  </h3>
                  <span className="font-mono-num text-[12px] text-[#85858b]">
                    {instances.length}
                  </span>
                </div>

                <div className="flex flex-col gap-1.5">
                  {ordered.map((inst, idx) => {
                    const selected = inst.id === activeInstance.id;
                    const dotColor = inst.isRunning
                      ? "#4cc38a"
                      : inst.accentColor || loaderDotColor(inst.loader);
                    return (
                      <div
                        key={inst.id} data-instance={inst.id}
                        onContextMenu={e=>menu(e,[["Изменить",()=>onOpenEdit(inst)],["Дублировать",()=>onDuplicate(inst)],["Открыть моды",()=>api.openFolder("mods:"+inst.id)],[t.common.delete,()=>onDelete(inst),inst.isRunning]])}
                        style={{ "--stagger-i": idx } as React.CSSProperties}
                        onClick={() => onSelectInstance(inst.id)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            onSelectInstance(inst.id);
                          }
                        }}
                        className={`group h-14 px-3.5 rounded-[10px] border flex items-center justify-between gap-3 t-fast active:scale-[0.995] cursor-pointer animate-stagger ${
                          selected
                            ? "surface-active"
                            : "bg-transparent border-transparent hover:bg-[#232325]/70"
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <button aria-label="Переместить сборку" className="cursor-grab touch-none text-white/40 hover:text-white" onClick={e=>e.stopPropagation()} onPointerDown={e=>{e.stopPropagation();e.currentTarget.setPointerCapture(e.pointerId)}} onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId)){const target=document.elementFromPoint(e.clientX,e.clientY)?.closest<HTMLElement>("[data-instance]")?.dataset.instance;if(target)move(inst.id,target)}}}><GripVertical size={15}/></button>
                          {inst.iconDataUrl ? (
                            <img
                              src={inst.iconDataUrl}
                              alt=""
                              className="w-7 h-7 rounded-[6px] object-cover border border-[rgba(237,237,237,0.1)] shrink-0"
                            />
                          ) : (
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: dotColor }}
                            />
                          )}
                          <div className="min-w-0">
                            <div className="text-[14px] font-medium text-[#ededed] truncate">
                              {inst.name}
                            </div>
                            <div className="font-mono-num text-[12px] text-[#85858b] truncate">
                              {inst.mcVersion} · {loaderDisplayName(inst.loader)}
                              {inst.lastPlayed
                                ? ` · ${formatShortDate(inst.lastPlayed, lang)}`
                                : ""}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono-num text-[12px] text-[#85858b] group-hover:hidden">
                            {cache.current.get(inst.id+":mod")?.items.length??inst.modCount}
                          </span>
                          <div
                            className="hidden group-hover:flex items-center gap-1"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              title={t.common.duplicate}
                              onClick={() => onDuplicate(inst)}
                              className="w-7 h-7 rounded-[6px] hover:bg-[#2a2a2d] flex items-center justify-center text-[#85858b] hover:text-[#ededed] t-fast cursor-pointer"
                            >
                              <Copy size={14} strokeWidth={1.5} />
                            </button>
                            <button
                              type="button"
                              title={t.instances.configure}
                              onClick={() => onOpenEdit(inst)}
                              className="w-7 h-7 rounded-[6px] hover:bg-[#2a2a2d] flex items-center justify-center text-[#85858b] hover:text-[#ededed] t-fast cursor-pointer"
                            >
                              <Settings2 size={14} strokeWidth={1.5} />
                            </button>
                            <button
                              type="button"
                              title={t.common.delete}
                              onClick={() => onDelete(inst)}
                              className="w-7 h-7 rounded-[6px] hover:bg-[#e5484d]/15 flex items-center justify-center text-[#85858b] hover:text-[#e5484d] t-fast cursor-pointer"
                            >
                              <Trash2 size={14} strokeWidth={1.5} />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Installed Content Panel */}
              <div className="rounded-[14px] bg-[#19191b] border border-[rgba(237,237,237,0.08)] p-5 flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[14px] font-medium text-[#ededed]">
                    {t.instances.installedContent}
                  </h3>
                  <button
                    type="button"
                    onClick={() => api.openFolder(`mods:${activeInstance.id}`)}
                    className="text-[12px] text-[#85858b] hover:text-[#ededed] flex items-center gap-1.5 t-fast cursor-pointer"
                  >
                    <FolderOpen size={14} strokeWidth={1.5} />
                    <span>{t.instances.modFilesDir}</span>
                  </button>
                </div>

                {/* Animated Sliding Segmented Tabs */}
                <SlateSegmented<ContentKind>
                  fullWidth
                  value={contentKind}
                  onChange={setContentKind}
                  options={[
                    { value: "mod", label: t.instances.contentMods },
                    { value: "resourcepack", label: t.instances.contentPacks },
                    { value: "shader", label: t.instances.contentShaders },
                  ]}
                />

                {preview&&contentKind==="shader"&&<div className="space-y-2 text-[13px] animate-page-enter">
                  <div className="flex items-center justify-between">{preview.title}<button onClick={()=>setPreview(null)}>Закрыть</button></div>
                  {preview.url?<img src={preview.url} alt={preview.title} className="max-h-60 rounded-lg object-contain"/>:"Автор не добавил превью"}
                </div>}
                {/* Content list */}
                {fileError && <p role="alert" className="text-sm text-red-400">{fileError}</p>}
                {loadingContent ? (
                  <Skeleton/>
                ) : contentKind==="mod" && (contentItems.length || cache.current.get(cacheKey)?.count) ? (
                  <ModList key={cacheKey} id={activeInstance.id} items={contentItems} replace={items=>{setContentItems(()=>items)}}
                    changed={(force)=>{const s=cache.current.get(cacheKey);if(s){s.at=force?0:Date.now();s.count=s.items.length}if(force)refreshFiles(v=>v+1);if(force||s?.count!==activeInstance.modCount)onModsChanged()}}/>
                ) : contentItems.length === 0 ? (
                  <div className="py-9 flex flex-col items-center gap-3 text-center">
                    <Package
                      size={20}
                      strokeWidth={1.5}
                      className="text-[#85858b]"
                    />
                    <p className="text-[13px] text-[#85858b]">
                      {t.instances.noModsHint}
                    </p>
                    <div className="flex items-center gap-2 flex-wrap justify-center">
                      <button
                        type="button"
                        onClick={onOpenBrowse}
                        className="h-8 px-3 rounded-[8px] bg-[#232325] hover:bg-[#2a2a2d] border border-[rgba(237,237,237,0.08)] text-[12px] text-[#ededed] t-fast active:scale-[0.98] cursor-pointer"
                      >
                        {t.instances.browseModsForInstance}
                      </button>
                      <button
                        type="button"
                        onClick={onImportFile}
                        className="h-8 px-3 rounded-[8px] bg-transparent hover:bg-[#232325] border border-[rgba(237,237,237,0.08)] text-[12px] text-[#a1a1a6] hover:text-[#ededed] t-fast cursor-pointer"
                      >
                        {t.instances.importFile}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col gap-1 max-h-[320px] overflow-y-auto pr-1">
                    {contentItems.map((item, idx) => (
                      <div
                        key={item.fileName.replace(/\.disabled$/, "") + ":" + idx}
                        style={{ "--stagger-i": idx } as React.CSSProperties}
                        className="h-12 px-3 rounded-[8px] hover:bg-[#232325]/60 flex items-center justify-between gap-3 t-fast"
                      >
                        <div className="min-w-0 flex-1">
                          <div
                            className={`text-[13px] font-medium truncate t-fast ${
                              (busyFiles.get(item.fileName) ?? item.enabled)
                                ? "text-[#ededed]"
                                : "text-[#85858b] line-through"
                            }`}
                          >
                            {item.name}
                          </div>
                          <div className="font-mono-num text-[11px] text-[#85858b] truncate">
                            {item.version} · {formatBytes(item.sizeBytes)} ·{" "}
                            {item.source}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {contentKind==="shader"&&<button className="text-[12px] cursor-pointer text-[var(--accent)]" onClick={()=>showShader(item)}>Превью</button>}
                          <SlateSwitch
                            checked={busyFiles.get(item.fileName) ?? item.enabled}
                            disabled={busyFiles.has(item.fileName)}
                            onChange={() => changeFile(item)}
                            ariaLabel={item.name}
                          />
                          <button
                            type="button"
                            disabled={busyFiles.has(item.fileName)}
                            onClick={() => changeFile(item, true)}
                            aria-label={t.common.delete}
                            className="w-7 h-7 rounded-[6px] hover:bg-[#e5484d]/15 flex items-center justify-center text-[#85858b] hover:text-[#e5484d] t-fast active:scale-[0.94] cursor-pointer"
                          >
                            <Trash2 size={14} strokeWidth={1.5} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
