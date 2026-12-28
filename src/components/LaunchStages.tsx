import { useText } from "../translate";
import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { Check } from "lucide-react";
import { SlateSpinner } from "./SlateUI";
import type { DownloadProgressEvent, Instance } from "../types";

const STAGES = ["Версия Minecraft", "Java", "Клиент и загрузчик", "Библиотеки и ресурсы", "Подготовка файлов", "Запуск процесса"] as const;
interface State { id: string; stage: number; progress: DownloadProgressEvent | null }

export function LaunchStages({ instances }: { instances: Instance[] }) {
  const tr = useText();
  const [state, setState] = useState<State | null>(null);
  useEffect(() => {
    const offs = [
      listen<{ instanceId: string; stage: number }>("launch-stage", ({ payload }) =>
        setState({ id: payload.instanceId, stage: payload.stage, progress: null })),
      listen<DownloadProgressEvent>("download-progress", ({ payload }) =>
        setState(s => s && payload.instanceId === s.id && !payload.done ? { ...s, progress: payload } : s)),
      // Running, stopped or failed: the launch is over either way.
      listen<{ instanceId: string; status: string }>("game-status", ({ payload }) => {
        if (payload.status !== "preparing") setState(s => (s?.id === payload.instanceId ? null : s));
      }),
    ];
    const failed = () => setState(null);
    window.addEventListener("slate-launch-failed", failed);
    return () => {
      offs.forEach(off => void off.then(f => f()).catch(() => {}));
      window.removeEventListener("slate-launch-failed", failed);
    };
  }, []);
  if (!state) return null;
  const p = state.progress;
  const part = !p ? 0 : p.totalBytes ? p.downloadedBytes / p.totalBytes : p.totalFiles ? p.completedFiles / p.totalFiles : 0;
  return <div role="status" className="ui-card fixed bottom-4 left-1/2 -translate-x-1/2 z-40 w-[360px] text-[12px] text-[#ededed] shadow-xl !p-4 space-y-2">
    <strong className="block truncate">{tr("Запуск:")} {instances.find(i => i.id === state.id)?.name}</strong>
    <ol className="space-y-1">
      {STAGES.map((label, i) => <li key={label} className={`flex items-center gap-2 ${i > state.stage ? "text-white/35" : ""}`}>
        <span className="size-4 grid place-items-center">
          {i < state.stage ? <Check size={14} className="text-[var(--accent)]" /> : i === state.stage ? <SlateSpinner size={12} /> : "·"}
        </span>
        <span className="mr-auto">{label === "Java" ? label : tr(label)}</span>
        {i === state.stage && part > 0 && <span className="font-mono-num">{Math.min(100, Math.round(part * 100))}%</span>}
      </li>)}
    </ol>
    <div className="h-1 rounded-full bg-white/10 overflow-hidden">
      <div className="h-full bg-[var(--accent)] transition-[width]" style={{ width: `${(state.stage + Math.min(1, part)) / STAGES.length * 100}%` }} />
    </div>
    {p && <p className="text-white/50 truncate">{p.message}</p>}
  </div>;
}
