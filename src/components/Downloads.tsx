import { useText } from "../translate";
import { useEffect, useState, useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";

import { formatSpeed } from "../utils/format";


type Job = { id: string; title: string; run: () => Promise<void> };
let jobs: Job[] = [];
let paused = false,
  running = false;
const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
};
const publish = () => {
  jobs = [...jobs];
  listeners.forEach((cb) => cb());
};
export function enqueue(job: Job) {
  if (jobs.some((j) => j.id === job.id)) return;
  jobs.push(job);
  publish();
  void drain();
}
export function useJobs() {
  return useSyncExternalStore(
    subscribe,
    () => jobs,
    () => jobs,
  );
}
async function drain() {
  if (running) return;
  running = true;
  try {
    while (!paused && jobs.length) {
      const current = jobs[0];
      try {
        await current.run();
      } catch (e) {
        window.dispatchEvent(new CustomEvent("slate-error", { detail: String(e) }));
      }
      jobs.shift();
      publish();
    }
  } finally {
    running = false;
  }
}
export function BatchControl({taskId}:{taskId:string}){
  const tr = useText();
 const [paused,set]=useState(false)
 if(!/^(client|libs|assets|modpack|mrpack)-/.test(taskId))return null
 return <button className="pointer-events-auto px-3 py-2 bg-[var(--bg-raised)] text-[13px] rounded-lg" onClick={async()=>{
   if(await invoke<boolean>("pause_batch",{taskId,paused:!paused}))set(!paused)
 }}>{paused?tr("Продолжить"):tr("Пауза")} · {({client:"Minecraft",libs:tr("Библиотеки"),assets:tr("Ресурсы"),modpack:tr("Сборка"),mrpack:tr("Импорт")} as Record<string,string>)[taskId.split("-")[0]]}</button>
}
export function Downloads() {
  const tr = useText();
  const queue = useJobs();
  const [speed, set] = useState(0);
  const [open, expand] = useState(false);
  useEffect(() => {
    if (!queue.length) return;
    let last = -1,
      at = performance.now(),
      alive = true;
    const timer = setInterval(async () => {
      try {
        const bytes = await invoke<number>("mod_transfer");
        const now = performance.now();
        if (last >= 0 && alive) set(((bytes - last) * 1000) / (now - at));
        last = bytes;
        at = now;
      } catch {
        clearInterval(timer);
      }
    }, 750);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [queue.length > 0]);
  if (!queue.length) return null;
  return (
    <div className="pointer-events-auto bg-[#19191b] rounded-xl border border-white/10 shadow-xl px-4 py-3 flex items-center gap-3 text-[13px] animate-toast-in">
      <div className="max-w-60">
        <button className="text-left cursor-pointer" aria-expanded={open} onClick={() => expand(!open)}>
          <b className="block truncate">{queue[0].title}</b>
          <span className="text-white/60">
            {queue.length} {tr("в очереди ·")} {paused ? tr("Приостановлено") : speed ? formatSpeed(speed) : tr("Подготовка")}
          </span>
        </button>
        {open && (
          <ol className="max-h-40 overflow-auto">
            {queue.slice(1).map((j) => (
              <li key={j.id} className="truncate py-1 text-white/70">
                {j.title} <button aria-label={tr("Убрать из очереди")} onClick={()=>{if(jobs[0]!==j){jobs=jobs.filter(item=>item!==j);publish()}}}>×</button>
              </li>
            ))}
          </ol>
        )}
      </div>
      <button
        className="ui-btn"
        onClick={async () => {
          const next = !paused;
          await invoke("mod_transfer", { paused: next });
          paused = next;
          publish();
          if (!paused) void drain();
        }}
      >
        {paused ? tr("Продолжить") : tr("Пауза")}
      </button>
    </div>
  );
}
export function Translation({ text }: { text: string }) {
  const tr = useText();
  const [value, set] = useState("");
  return (
    <div className="text-[13px]">
      <button
        className="text-[var(--accent)] cursor-pointer"
        onClick={async () => {
          if (value) {
            set("");
            return;
          }
          set(tr("Переводим…"));
          try {
            const chunks = text.match(/[\s\S]{1,120}/gu) || [];
            const result = [];
            for (const q of chunks) {
              const response = await fetch(
                "https://api.mymemory.translated.net/get?langpair=en%7Cru&q=" + encodeURIComponent(q),
              );
              const data = await response.json();
              if (!response.ok || data.responseStatus !== 200) throw Error();
              result.push(data.responseData.translatedText);
            }
            set(result.join(" "));
          } catch {
            set(tr("Сервис перевода недоступен"));
          }
        }}
      >
        {value ? tr("Скрыть перевод") : tr("Перевести на русский · MyMemory")}
      </button>
      {value && <p className="mt-2">{value}</p>}
    </div>
  );
}
