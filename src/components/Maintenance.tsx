import { SlateCheckbox, SlateSpinner } from "./SlateUI";
import { useEffect, useState, useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { formatBytes } from "../utils/format";
import type { Instance } from "../types";

type Props = {
  instance: Instance;
  disabled: boolean;
  launch: (instance: Instance, server?: string, mode?: string) => void;
  changed: () => void;
};
const button = "ui-btn";
const choices = {
  memory: "Память",
  history: "Откат модов",
  trash: "Корзина",
  configs: "Конфигурации",
  stats: "Статистика",
};
type Action = keyof typeof choices;
type World = { image?: string; name: string; date: number; size: number };

export function Worlds({ instanceId }: { instanceId: string }) {
  const [worlds, set] = useState<World[] | null>(null);
  const [error, fail] = useState("");
  useEffect(() => {
    invoke<World[]>("maintenance", { instanceId, action: "worlds" })
      .then(set)
      .catch((e) => fail(String(e)));
  }, [instanceId]);
  return (
    <div className="space-y-2">
      <h3 className="text-[14px] font-medium">Миры сборки</h3>
      {worlds?.length === 0 && <p className="text-[var(--text-secondary)]">В этой сборке пока нет миров.</p>}
      {error ||
        worlds?.map((w) => (
          <div key={w.name} className="flex items-center gap-3">
            {w.image && <img className="rounded-lg size-10" src={w.image} alt="" />}
            <b className="flex-1 truncate">{w.name}</b>
            <span>{new Date(w.date).toLocaleString()}</span>
            {formatBytes(w.size)}
          </div>
        ))}
      <WorldBackups instanceId={instanceId} />
    </div>
  );
}

const backupDate = (name: string) =>
  name.replace(/^(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d).*$/, "$3.$2.$1 $4:$5:$6");

function WorldBackups({ instanceId }: { instanceId: string }) {
  const [list, set] = useState<string[]>([]);
  const [confirm, ask] = useState("");
  const [busy, wait] = useState(false);
  const [message, tell] = useState("");
  const load = () => invoke<string[]>("world_backups", { instanceId }).then(set).catch((e) => tell(String(e)));
  useEffect(() => { void load(); }, [instanceId]);
  const run = async (restoreName: string | null) => {
    wait(true);
    ask("");
    tell("");
    try {
      await invoke("world_backup", { instanceId, restoreName });
      await load();
      tell(restoreName ? "Миры восстановлены. Прежнее состояние сохранено новой копией." : "Готово");
    } catch (e) {
      tell(String(e));
    } finally {
      wait(false);
    }
  };
  return (
    <div className="instance-backups space-y-2 text-[13px]">
      <div className="flex items-center gap-3">
        <div className="flex-1">
          <h3>Сохранённые копии</h3>
          <p>Хранятся три последние копии.</p>
        </div>
        <button className={button} disabled={busy} onClick={() => run(null)}>Создать копию</button>
      </div>
      {list.map((name) => (
        <div key={name} className="flex items-center gap-3">
          <span className="flex-1">{backupDate(name)}</span>
          <button className={button} disabled={busy} onClick={() => (confirm === name ? run(name) : ask(name))}>
            {confirm === name ? "Заменить все миры этой копией?" : "Восстановить"}
          </button>
        </div>
      ))}
      {message && <p className="text-white/70">{message}</p>}
    </div>
  );
}

// One preference across all instances. Keep writes ordered even across tab changes.
let cleanup = { checked: false, error: "" };
let saved = false;
let revision = 0;
let pending: Promise<void> | undefined;
const listeners = new Set<() => void>();

function updateCleanup(checked: boolean, error = "") {
  cleanup = { checked, error };
  listeners.forEach((notify) => notify());
}

function persistCleanup(enabled?: boolean) {
  const request = ++revision;
  if (enabled !== undefined) updateCleanup(enabled);
  pending = (pending ?? Promise.resolve()).then(async () => {
    try {
      saved = await invoke<boolean>("auto_cleanup", { enabled });
      if (request === revision && saved !== cleanup.checked) updateCleanup(saved);
    } catch (error) {
      if (request === revision) {
        updateCleanup(saved, String(error));
        pending = undefined;
      }
    }
  });
}

function subscribeCleanup(notify: () => void) {
  listeners.add(notify);
  if (!pending) persistCleanup();
  return () => { listeners.delete(notify); };
}

const cleanupSnapshot = () => cleanup;

function AutoCleanup() {
  const { checked, error } = useSyncExternalStore(subscribeCleanup, cleanupSnapshot, cleanupSnapshot);
  return (
    <>
      <SlateCheckbox
        checked={checked}
        onChange={persistCleanup}
        label="При старте очищать кэш старше 30 дней и неиспользуемые Java от Slate старше 90 дней"
      />
      {error && <p role="alert" className="text-red-300">Ошибка автоочистки — {error}</p>}
    </>
  );
}

export function Maintenance({ instance, disabled, launch, changed }: Props) {
  const [action, set] = useState<Action>();
  const [files, list] = useState<string[]>([]);
  const [selected, select] = useState("");
  const [text, edit] = useState("");
  const [busy, wait] = useState(false);
  const [message, tell] = useState("");
  const [ram, suggest] = useState(0);
  const [confirm, ask] = useState("");
  const call = <T,>(action: string, name?: string, value?: string) =>
    invoke<T>("maintenance", { instanceId: instance.id, action, name, value });
  async function run(task: () => Promise<void>) {
    wait(true);
    tell("");
    ask("");
    try {
      await task();
    } catch (e) {
      tell(String(e));
    } finally {
      wait(false);
    }
  }
  async function view(a: Action) {
    set(a);
    list([]);
    select("");
    suggest(0);
    if (a === "memory") {
      const v = await call<{ mb: number; available: number; total: number }>(a);
      suggest(v.mb);
      tell(
        "Доступно " +
          v.available +
          " из " +
          v.total +
          " МБ · " +
          instance.modCount +
          " модов · Рекомендация " +
          v.mb +
          " МБ",
      );
    } else if (a === "stats") {
      tell(
        "Запусков с момента обновления — " +
          (await call<number>(a)) +
          " · В игре " +
          Math.floor(instance.playTimeSecs / 3600) +
          " ч " +
          (Math.floor(instance.playTimeSecs / 60) % 60) +
          " мин",
      );
    } else {
      const rows = await call<string[]>(a);
      list(rows);
      if (!rows.length) tell("Здесь пока пусто");
    }
  }
  return (
    <div className="space-y-3">
      <div className="relative flex gap-2 flex-wrap pr-6">
        {busy && <span role="status" aria-label="Выполняется" className="absolute right-0 top-2"><SlateSpinner /></span>}
        {(Object.keys(choices) as Action[]).map((a) => (
          <button
            key={a}
            className={button}
            aria-pressed={a === action}
            disabled={busy}
            onClick={() => run(() => view(a))}
          >
            {choices[a]}
          </button>
        ))}
      </div>
      {action === "history" && <p>Восстановление заменит папку mods. Сохраняются пять последних копий.</p>}
      {files.map((file) => (
        <div key={file} className="flex items-center gap-2">
          <span className="flex-1 break-all">
            {action === "history"
              ? new Date(
                  file.replace(/^(....)(..)(..)(..)(..)(..)(...)$/, "$1-$2-$3T$4:$5:$6.$7Z"),
                ).toLocaleString()
              : action === "trash"
                ? file.slice(37)
                : file}
          </span>
          <button
            className={button}
            disabled={busy || disabled}
            onClick={() => {
              if (action === "history" && confirm !== file) {
                ask(file);
                return;
              }
              void run(async () => {
                if (action === "configs") {
                  edit(await call<string>("read", file));
                  select(file);
                } else if (action) {
                  await call(action === "history" ? "rollback" : "recover", file);
                  changed();
                  await view(action);
                  tell("Восстановлено");
                }
              });
            }}
          >
            {action === "configs" ? "Открыть" : confirm === file ? "Подтвердить замену" : "Восстановить"}
          </button>
        </div>
      ))}
      {selected && (
        <div className="space-y-2">
          <p>{selected}</p>
          <textarea
            className="w-full rounded-lg bg-black/30 font-mono p-3 h-64"
            spellCheck={false}
            value={text}
            onChange={(e) => edit(e.target.value)}
          />
          <button
            className={button}
            disabled={disabled || busy}
            onClick={() =>
              run(async () => {
                await call("write", selected, text);
                tell("Сохранено. Предыдущая версия рядом с файлом в .slate-backup");
              })
            }
          >
            Сохранить с копией
          </button>
        </div>
      )}
      <div role="status" className="empty:hidden">{message}</div>
      {!!ram && (
        <button
          className={button}
          disabled={disabled || busy}
          onClick={() =>
            run(async () => {
              await call("setMemory", String(ram));
              changed();
              tell("Память обновлена");
            })
          }
        >
          Применить {ram} МБ
        </button>
      )}
      <AutoCleanup />
      <div className="pt-3 border-t border-white/10 flex flex-wrap gap-2">
        <button
          className={button}
          disabled={disabled || busy}
          onClick={() =>
            run(async () => {
              const report = await invoke<{ added: number; unknown: number }>("fix_dependencies", {
                instanceId: instance.id,
              });
              changed();
              tell(
                "Установлено зависимостей: " +
                  report.added +
                  " · Не распознано на Modrinth: " +
                  report.unknown,
              );
            })
          }
        >
          Исправить зависимости модов
        </button>
        <button
          className={button}
          disabled={disabled || busy}
          onClick={() => launch(instance, undefined, "repair")}
        >
          Проверить и восстановить файлы игры
        </button>
        <button
          className={button}
          disabled={disabled || busy}
          onClick={() => launch(instance, undefined, "safe")}
        >
          Запустить без модов в отдельной папке
        </button>
        <button
          className={button}
          disabled={disabled || busy}
          onClick={() => run(async () => tell("Освобождено " + formatBytes(await call<number>("cleanup"))))}
        >
          Очистить кэш старше 30 дней
        </button>
      </div>
    </div>
  );
}
