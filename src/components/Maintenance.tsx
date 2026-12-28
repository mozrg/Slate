import { useText } from "../translate";
import { SlateCheckbox, SlateSpinner } from "./SlateUI";
import { useEffect, useState, useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { formatBytes } from "../utils/format";
import { ArrowLeft, ChevronRight, HardDrive, MemoryStick, Package, Wrench } from "lucide-react";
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
} as const;
type Action = keyof typeof choices;
const groups = [
  { id: "repair", label: "Запуск и восстановление", hint: "Проверка файлов игры и запуск без модов", icon: Wrench, actions: [] },
  { id: "mods", label: "Моды", hint: "Зависимости, откат версий и корзина", icon: Package, actions: ["history", "trash"] },
  { id: "storage", label: "Файлы и кэш", hint: "Редактор конфигураций и очистка кэша", icon: HardDrive, actions: ["configs"] },
  { id: "performance", label: "Память и статистика", hint: "Рекомендации по памяти и время в игре", icon: MemoryStick, actions: ["memory", "stats"] },
] as const;
type Group = typeof groups[number];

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
  const tr = useText();
  const { checked, error } = useSyncExternalStore(subscribeCleanup, cleanupSnapshot, cleanupSnapshot);
  return (
    <>
      <SlateCheckbox
        checked={checked}
        onChange={persistCleanup}
        label={tr("При старте очищать кэш старше 30 дней и неиспользуемые Java от Slate старше 90 дней")}
      />
      {error && <p role="alert" className="text-red-300">{tr("Ошибка автоочистки —")} {error}</p>}
    </>
  );
}

export function Maintenance({ instance, disabled, launch, changed }: Props) {
  const tr = useText();
  const [group, setGroup] = useState<Group>();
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
        tr("Доступно ") +
          v.available +
          tr(" из ") +
          v.total +
          tr(" МБ · ") +
          instance.modCount +
          tr(" модов · Рекомендация ") +
          v.mb +
          tr(" МБ"),
      );
    } else if (a === "stats") {
      tell(
        tr("Запусков с момента обновления — ") +
          (await call<number>(a)) +
          tr(" · В игре ") +
          Math.floor(instance.playTimeSecs / 3600) +
          tr(" ч ") +
          (Math.floor(instance.playTimeSecs / 60) % 60) +
          tr(" мин"),
      );
    } else {
      const rows = await call<string[]>(a);
      list(rows);
      if (!rows.length) tell(tr("Здесь пока пусто"));
    }
  }
  if (!group) {
    return (
      <div className="tool-groups">
        {groups.map((item) => (
          <button key={item.id} className="tool-group" onClick={() => setGroup(item)}>
            <item.icon size={18} strokeWidth={1.6} />
            <span>
              <strong>{tr(item.label)}</strong>
              <span className="item-meta">{tr(item.hint)}</span>
            </span>
            <ChevronRight size={15} />
          </button>
        ))}
      </div>
    );
  }
  function back() {
    tell("");
    ask("");
    if (selected) {
      select("");
      edit("");
    } else if (action) {
      set(undefined);
      list([]);
      suggest(0);
    } else {
      setGroup(undefined);
    }
  }
  return (
    <div className="space-y-3 animate-page-enter">
      <div className="flex items-center gap-3">
        <button className="history-toggle" disabled={busy} onClick={back}>
          <ArrowLeft size={15} /> {selected ? tr("Конфигурации") : action ? group.label : tr("Инструменты")}
        </button>
        <span className="truncate font-medium">{selected || tr(action ? choices[action] : group.label)}</span>
        {busy && <SlateSpinner />}
      </div>
      {!action && <div className="tool-choices">
        {(group.actions as readonly Action[]).map((a) => (
          <button key={a} disabled={busy} onClick={() => run(() => view(a))}>
            {a === "memory" ? tr("Подобрать объём памяти") : tr(choices[a])} <ChevronRight size={15} />
          </button>
        ))}
        {group.id === "repair" && <>
          <button disabled={disabled || busy} onClick={() => launch(instance, undefined, "repair")}>
            {tr("Проверить и восстановить файлы игры")} <ChevronRight size={15} />
          </button>
          <button disabled={disabled || busy} onClick={() => launch(instance, undefined, "safe")}>
            {tr("Запустить без модов в отдельной папке")} <ChevronRight size={15} />
          </button>
        </>}
        {group.id === "mods" && <button disabled={disabled || busy} onClick={() => run(async () => {
          const report = await invoke<{ added: number; unknown: number }>("fix_dependencies", { instanceId: instance.id });
          changed();
          tell(tr("Установлено зависимостей: ") + report.added + tr(" · Не распознано на Modrinth: ") + report.unknown);
        })}>
          {tr("Исправить зависимости модов")} <ChevronRight size={15} />
        </button>}
        {group.id === "storage" && <>
          <button disabled={disabled || busy}
            onClick={() => run(async () => tell(tr("Освобождено ") + formatBytes(await call<number>("cleanup"))))}>
            {tr("Очистить кэш старше 30 дней")} <ChevronRight size={15} />
          </button>
          <div className="pt-3"><AutoCleanup /></div>
        </>}
      </div>}
      {action === "history" && <p>{tr("Восстановление заменит папку mods. Сохраняются пять последних копий.")}</p>}
      {!selected && files.map((file) => (
        <div key={file} className="instance-item">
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
                  tell(tr("Восстановлено"));
                }
              });
            }}
          >
            {action === "configs" ? tr("Открыть") : confirm === file ? tr("Подтвердить замену") : tr("Восстановить")}
          </button>
        </div>
      ))}
      {selected && (
        <div className="space-y-2">
          <textarea
            aria-label={selected}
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
                tell(tr("Сохранено. Предыдущая версия рядом с файлом в .slate-backup"));
              })
            }
          >
            {tr("Сохранить с копией")}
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
              tell(tr("Память обновлена"));
            })
          }
        >
          {tr("Применить")} {ram} {tr("МБ")}
        </button>
      )}
    </div>
  );
}
