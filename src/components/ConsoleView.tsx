import { useText } from "../translate";
import { askConfirm } from "./Dialog";
import {useSession,useScroll} from "./WorkspaceUI"
import { cause, cleanLog, diagnosis,repair } from "../diagnostics";
import { invoke } from "@tauri-apps/api/core";
import { suspects, type ModInfo } from "../bisect";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, Search, Trash2 } from "lucide-react";
import type { GameLogEvent, GameStatusEvent, Instance } from "../types";
import type { LocaleStrings } from "../i18n";
import { SlateCheckbox, SlateSegmented } from "./SlateUI";

interface ConsoleViewProps {
  instances:Instance[];refresh:()=>void;
  t: LocaleStrings;
  logs: GameLogEvent[];
  lastStatus: GameStatusEvent | null;
  runningInstance: Instance | undefined;
  onClear: () => void;
  onSettings: (instanceId: string) => void;
  onSafeLaunch: (instanceId: string) => void;
  onRepair: (instanceId: string) => Promise<void>;
  onFindMod: (instanceId: string) => void;
  onOpenReports: (instanceId: string) => void;
}

type LogLevelFilter = "ALL" | "INFO" | "WARN" | "ERROR";

export const ConsoleView: React.FC<ConsoleViewProps> = ({
  t,instances,refresh,
  logs,
  lastStatus,
  runningInstance,
  onClear,
  onSettings,
  onSafeLaunch,
  onRepair,
  onFindMod,
  onOpenReports,
}) => {
  const tr = useText();
  const [filterText, setFilterText] = useSession("log.search","");
  const [levelFilter, setLevelFilter] = useSession<LogLevelFilter>("log.level","ALL");
  const [autoScroll, setAutoScroll] = useSession("log.auto",true);
  const [copied, setCopied] = useState(false);
  const scrollRef = useScroll("log.scroll");

  const filtered = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return logs.filter((entry) => {
      if (levelFilter !== "ALL" && entry.level !== levelFilter) return false;
      if (q && !entry.line.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [logs, filterText, levelFilter]);

  useEffect(() => {
    if (autoScroll && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [filtered, autoScroll]);

  const crash = lastStatus?.status === "crashed" ? logs.filter(l=>l.instanceId===lastStatus.instanceId) : null;
  const [report,setReport]=useState(""),[result,feedback]=useState(""),[saving,save]=useState(false)
  const text=report+"\n"+(crash?.map(l=>l.line).join("\n")||"")
  const fix=repair(text)
  async function applyFix(){
    if(!crashedId||!fix)return
    const instanceId=crashedId
    save(true)
    try{
      if (fix === "files") {
        await onRepair(instanceId);
        return;
      }
      if(fix==="dependencies"){
        if(!await askConfirm(tr("Установить недостающие зависимости активных модов с Modrinth?"),tr("Установить")))return
        const res=await invoke<{added:number}>("fix_dependencies",{instanceId})
        feedback(res.added?tr("Установлено зависимостей: ")+res.added:tr("Подходящих зависимостей не найдено."))
      }else{
        const current=instances.find(i=>i.id===instanceId)?.memoryMb
        const {available,total}=await invoke<{available:number,total:number}>("maintenance",{instanceId,action:"memory"})
        if(!current)throw Error(tr("Проверьте настройки сборки"))
        const mb=Math.floor(Math.min(8192,current+1024,available-1024,total/2)/256)*256
        if(mb<=current)throw Error(tr("Недостаточно свободной памяти для безопасного увеличения лимита."))
        if(!await askConfirm(tr("Изменить лимит с ")+current+tr(" до ")+mb+tr(" МБ?"),tr("Изменить")))return
        await invoke("maintenance",{instanceId,action:"setMemory",name:String(mb)})
        feedback(tr("Новый лимит — ")+mb+tr(" МБ. Перезапустите игру."))
      }
      refresh()
    }catch(e){feedback(String(e))}finally{save(false)}
  }
  const [blamed, setBlamed] = useState<string[]>([]);
  const crashedId = lastStatus?.status === "crashed" ? lastStatus.instanceId : null;
  useEffect(() => {
    setBlamed([]);setReport("");feedback("");
    if (!crashedId) return;
    let current = true;
    Promise.all([
      invoke<string | null>("crash_report", { instanceId: crashedId }),
      invoke<ModInfo[]>("mod_graph", { instanceId: crashedId }).catch(()=>[]),
    ]).then(([report, mods]) => { if (current && report){setReport(report);setBlamed(suspects(report, mods))} })
      .catch(() => {});
    return () => { current = false; };
  }, [crashedId]);
  const handleCopy = async (rows = filtered) => {
    const text = rows
      .map((l) => `[${l.timestamp}] [${l.level}] ${l.line}`)
      .join("\n");
    try { await navigator.clipboard.writeText(cleanLog(text, tr)); } catch { setCopied(false); return; }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="h-full flex flex-col px-8 py-6 gap-4 overflow-hidden animate-page-enter">
      {crash && lastStatus && <aside className="rounded-xl border border-red-400/25 bg-red-400/5 p-4 text-sm shrink-0">
        <strong>{tr("Minecraft завершился с ошибкой")} {lastStatus.exitCode}</strong>
        <p className="mt-1 text-white/70">{diagnosis(text, tr)}</p>
        {cause(text, tr) && <p className="mt-1 font-mono-num text-[11px] text-red-300 break-all select-text">{cause(text, tr)}</p>}
        {blamed.length > 0 && <p className="mt-2 break-all">{tr("В crash-report упоминаются:")} <strong>{blamed.join(", ")}</strong>{tr(". Это подсказка, а не точный приговор.")}</p>}
        <div className="mt-3 flex flex-wrap gap-2 text-[12px]">
          {fix && <button disabled={saving} className="ui-btn-primary" onClick={applyFix}>
            {saving ? tr("Проверка…") : fix === "files" ? tr("Проверить файлы игры")
              : fix === "heap" ? tr("Увеличить лимит памяти") : tr("Установить зависимости")}
          </button>}
          {result&&<p role="status">{result}</p>}
          {([
            [tr("Java и память"), () => onSettings(lastStatus.instanceId)],
            [tr("Запустить без модов"), () => onSafeLaunch(lastStatus.instanceId)],
            [tr("Найти проблемный мод"), () => onFindMod(lastStatus.instanceId)],
            [tr("Папка crash-reports"), () => onOpenReports(lastStatus.instanceId)],
            [copied ? tr("Скопировано") : tr("Скопировать лог"), () => handleCopy(crash)],
          ] as [string, () => void][]).map(([label, action]) =>
            <button key={label} className="ui-btn" onClick={action}>{label}</button>)}
        </div>
      </aside>}
      {/* Header */}
      <div className="flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3">
          <h1 className="text-[28px] leading-[1.15] font-medium text-[#ededed] tracking-[-0.015em]">
            {t.console.title}
          </h1>
          {runningInstance ? (
            <span className="flex items-center gap-2 font-mono-num text-[12px] text-[#4cc38a]">
              <span className="w-2 h-2 rounded-full bg-[#4cc38a]" />
              {runningInstance.name}
              {lastStatus?.pid ? ` · ${t.console.pidLabel} ${lastStatus.pid}` : ""}
            </span>
          ) : lastStatus?.exitCode !== null && lastStatus?.exitCode !== undefined ? (
            <span
              className={`font-mono-num text-[12px] ${
                lastStatus.exitCode === 0 ? "text-[#85858b]" : "text-[#e5484d]"
              }`}
            >
              {t.console.exitCodeLabel} {lastStatus.exitCode}
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => handleCopy()}
            disabled={filtered.length === 0}
            className="h-8 px-3 rounded-[8px] bg-[#19191b] hover:bg-[#232325] disabled:opacity-40 border border-[rgba(237,237,237,0.08)] text-[12px] text-[#a1a1a6] hover:text-[#ededed] flex items-center gap-1.5 t-fast active:scale-[0.97] cursor-pointer"
          >
            {copied ? (
              <Check size={14} strokeWidth={1.5} className="text-[#4cc38a]" />
            ) : (
              <Copy size={14} strokeWidth={1.5} />
            )}
            <span>{copied ? t.common.copied : t.console.copyAll}</span>
          </button>
          <button
            type="button"
            onClick={onClear}
            disabled={logs.length === 0}
            className="h-8 px-3 rounded-[8px] bg-[#19191b] hover:bg-[#232325] disabled:opacity-40 border border-[rgba(237,237,237,0.08)] text-[12px] text-[#a1a1a6] hover:text-[#ededed] flex items-center gap-1.5 t-fast active:scale-[0.97] cursor-pointer"
          >
            <Trash2 size={14} strokeWidth={1.5} />
            <span>{t.console.clear}</span>
          </button>
        </div>
      </div>

      {/* Filter toolbar (100% custom controls) */}
      <div className="flex items-center gap-3 shrink-0 flex-wrap">
        <div className="relative flex-1 min-w-[200px] max-w-[360px]">
          <Search
            size={14}
            strokeWidth={1.5}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-[#85858b]"
          />
          <input
            type="text"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder={t.console.filterPlaceholder}
            className="w-full h-9 pl-8 pr-3 rounded-[8px] bg-[#19191b] border border-[rgba(237,237,237,0.08)] focus:border-[rgba(237,237,237,0.2)] text-[13px] text-[#ededed] placeholder:text-[#85858b] t-fast"
          />
        </div>

        <SlateSegmented<LogLevelFilter>
          value={levelFilter}
          onChange={setLevelFilter}
          options={[
            { value: "ALL", label: t.console.levelAll },
            { value: "INFO", label: "INFO" },
            { value: "WARN", label: "WARN" },
            { value: "ERROR", label: "ERROR" },
          ]}
        />

        <div className="ml-auto">
          <SlateCheckbox
            checked={autoScroll}
            onChange={setAutoScroll}
            label={t.console.autoScroll}
          />
        </div>
      </div>

      {/* Monospace log buffer */}
      <div
        ref={scrollRef}
        className="flex-1 rounded-[12px] bg-[#0f0f10] border border-[rgba(237,237,237,0.08)] p-4 overflow-y-auto font-mono-num text-[12px] leading-[19px] select-text"
      >
        {filtered.length === 0 ? (
          <div className="h-full flex items-center justify-center text-[#85858b] font-sans text-[13px]">
            {t.console.emptyState}
          </div>
        ) : (
          <div className="flex flex-col gap-0.5">
            {filtered.map((entry, idx) => {
              const color =
                entry.level === "ERROR"
                  ? "text-[#e5484d]"
                  : entry.level === "WARN"
                    ? "text-[#d9a05b]"
                    : entry.level === "DEBUG"
                      ? "text-[#85858b]"
                      : "text-[#d4d4d8]";
              return (
                <div key={idx} className="flex gap-3 break-all">
                  <span className="text-[#626269] shrink-0 select-none">
                    {entry.timestamp}
                  </span>
                  <span
                    className={`w-11 shrink-0 select-none ${
                      entry.level === "ERROR"
                        ? "text-[#e5484d]"
                        : entry.level === "WARN"
                          ? "text-[#d9a05b]"
                          : "text-[#85858b]"
                    }`}
                  >
                    {entry.level}
                  </span>
                  <span className={color}>{entry.line.replace(/^\[\d{2}:\d{2}:\d{2}\] \[([^\]]*)\/(?:INFO|WARN|ERROR|DEBUG|FATAL)\]/, "[$1]")}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
