import { useText, Language } from "../translate";
import { useContext, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ChevronDown, Globe2, History, Plus } from "lucide-react";
import { askConfirm } from "./Dialog";
import { SlateSpinner } from "./SlateUI";
import { formatBytes } from "../utils/format";

type World = { image?: string; name: string; date: number; size: number };
type Backup = { name: string; automatic: boolean; date: Date };

// Manual copies have a local timestamp, automatic snapshots use UTC.
export function backupEntry(name: string, automatic: boolean): Backup {
  const stamp = automatic
    ? name.replace(/^(....)(..)(..)(..)(..)(..)(...)$/, "$1-$2-$3T$4:$5:$6.$7Z")
    : name.replace(/^(....)(..)(..)-(..)(..)(..)/, "$1-$2-$3T$4:$5:$6");
  return { name, automatic, date: new Date(stamp) };
}

function timestamp(date: Date, fallback: string, lang: string) {
  return Number.isNaN(date.getTime()) ? fallback : date.toLocaleString(lang, {
    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

export function Worlds({ instanceId, disabled, busy, onBusy }: {
  instanceId: string;
  disabled: boolean;
  busy: boolean;
  onBusy: (busy: boolean) => void;
}) {
  const tr = useText();
  const lang = useContext(Language);
  const [worlds, setWorlds] = useState<World[]>();
  const [backups, setBackups] = useState<Backup[]>();
  const [expanded, setExpanded] = useState(false);
  const [revision, refresh] = useState(0);
  const [worldError, setWorldError] = useState("");
  const [historyError, setHistoryError] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setWorldError("");
    invoke<World[]>("maintenance", { instanceId, action: "worlds" })
      .then((list) => { if (active) setWorlds(list); })
      .catch((e) => { if (active) setWorldError(String(e)); });
    return () => { active = false; };
  }, [instanceId, revision]);

  useEffect(() => {
    if (!expanded) return;
    let active = true;
    setHistoryError("");
    Promise.allSettled([
      invoke<string[]>("world_backups", { instanceId }),
      invoke<string[]>("instance_tool", { instanceId, action: "backups" }),
    ]).then((results) => {
      if (!active) return;
      const entries: Backup[] = [];
      const errors: string[] = [];
      results.forEach((result, index) => {
        if (result.status === "rejected") errors.push(String(result.reason));
        else entries.push(...result.value.map((name) => backupEntry(name, index === 1)));
      });
      setHistoryError(errors.join(" · "));
      setBackups(entries.sort((a, b) => b.date.getTime() - a.date.getTime()));
    });
    return () => { active = false; };
  }, [instanceId, revision, expanded]);

  async function run(copy?: Backup) {
    if (busy || disabled) return;
    if (copy && !(await askConfirm(
      tr("Заменить все миры этой сборки копией от ") + timestamp(copy.date, copy.name, lang) + "?", tr("Восстановить"), true,
    ))) return;
    onBusy(true);
    setError("");
    setMessage("");
    try {
      if (copy?.automatic) {
        await invoke("instance_tool", { instanceId, action: "restore", name: copy.name });
      } else {
        await invoke("world_backup", { instanceId, restoreName: copy?.name ?? null });
      }
      setMessage(copy ? tr("Миры восстановлены") : tr("Копия создана"));
      refresh((n) => n + 1);
    } catch (e) {
      setError(String(e));
    } finally {
      onBusy(false);
    }
  }

  return (
    <div className="world-panel">
      {worldError ? <p role="alert">{worldError}</p> : !worlds ? <SlateSpinner /> : worlds.length ? (
        <div className="max-h-[300px] overflow-y-auto">
          {worlds.map((w) => (
            <div key={w.name} className="instance-item">
              {w.image ? <img className="rounded-lg size-10" src={w.image} alt="" /> : <Globe2 size={19} />}
              <span className="flex-1 truncate">{w.name}</span>
              <span className="item-meta">{timestamp(new Date(w.date), "", lang)}</span>
              <span className="item-meta text-right min-w-16">{formatBytes(w.size)}</span>
            </div>
          ))}
        </div>
      ) : <div className="instance-empty"><Globe2 size={24} /><strong>{tr("В сборке пока нет миров")}</strong></div>}
      <div className="world-actions">
        <button className="history-toggle" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          <History size={16} /> {tr("Резервные копии")} <ChevronDown size={14} />
        </button>
        {busy && <SlateSpinner />}
        <button className="ui-btn ml-auto" disabled={busy || disabled || !worlds?.length} onClick={() => run()}>
          <Plus size={14} /> {tr("Создать копию")}
        </button>
      </div>
      {error && <p role="alert" className="text-red-300 break-words">{error}</p>}
      {message && <p role="status" className="item-meta">{message}</p>}
      {expanded && <div className="animate-page-enter">
        <p className="item-meta">{tr("Хранятся 3 сохранённые и 5 автоматических копий. Автокопии создаются перед запуском и изменением модов, если миры изменились.")}</p>
        {historyError && <p role="alert" className="text-red-300 break-words">{historyError}</p>}
        {!backups ? <SlateSpinner /> : !historyError && !backups.length && <p>{tr("Копий пока нет.")}</p>}
        {backups?.map((copy) => (
          <div className="instance-item" key={copy.name}>
            <span>{timestamp(copy.date, copy.name, lang)}</span>
            <span className="item-meta">{copy.automatic ? tr("Автоматическая") : tr("Сохранённая")}</span>
            <button className="ui-btn ml-auto" disabled={busy || disabled} onClick={() => run(copy)}>{tr("Восстановить")}</button>
          </div>
        ))}
      </div>}
    </div>
  );
}
