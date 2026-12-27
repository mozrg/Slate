import { menu } from "./WorkspaceUI";
import { SlateSpinner } from "./SlateUI";
import { SlateDialog } from "./Dialog";
import { Maintenance, Worlds } from "./Maintenance";
import { useState, useEffect, useId } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Wrench,
  Globe2,
  Package,
  Server,
  Images,
  PackageOpen,
  RefreshCw,
  X,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import type { Instance } from "../types";

const btn = "ui-btn";
const tabs = [
  ["content", "Моды и ресурсы", Package],
  ["backups", "Миры", Globe2],
  ["servers", "Серверы", Server],
  ["gallery", "Скриншоты", Images],
  ["maintenance", "Инструменты", Wrench],
] as const;
export type InstanceTab = (typeof tabs)[number][0];
export function instanceTab(value: string): InstanceTab {
  return tabs.find(([id]) => id === value)?.[0] ?? "content";
}

export function ExportDialog({ instance, close }: { instance: Instance; close: () => void }) {
  const [busy, setBusy] = useState(false);
  const [path, setPath] = useState<string | null>(null);
  const [error, setError] = useState("");
  async function save() {
    setBusy(true);
    setError("");
    try {
      setPath(await invoke<string | null>("instance_tool", { instanceId: instance.id, action: "export" }));
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <SlateDialog title="Экспорт сборки" close={() => { if (!busy) close(); }}>
      <div className="flex items-center gap-2">
        <PackageOpen size={17} className="shrink-0 text-[var(--accent)]" />
        <strong className="truncate">{instance.name}</strong>
      </div>
      {path ? (
        <p role="status" className="break-all">Сохранено в {path}</p>
      ) : (
        <>
          <p>В архив войдут активные моды, ресурспаки и шейдеры в формате JAR и ZIP. Миры, аккаунты и настройки останутся на компьютере.</p>
          <p className="text-[var(--text-secondary)]">Перед отправкой проверьте права на распространение файлов.</p>
          {error && <p role="alert" className="break-words text-red-300">{error}</p>}
        </>
      )}
      <div className="flex justify-end gap-2">
        <button className="ui-btn" disabled={busy} onClick={close}>{path ? "Готово" : "Отмена"}</button>
        {!path && <button autoFocus className="ui-btn-primary" disabled={busy} onClick={save}>
          {busy && <SlateSpinner />} Сохранить .mrpack
        </button>}
      </div>
    </SlateDialog>
  );
}
type Status = { ms: number; online: number | null; max: number | null };

function ServerRow({
  address,
  remove,
  join,
  disabled,
}: {
  address: string;
  remove: () => void;
  join: () => void;
  disabled: boolean;
}) {
  const [status, setStatus] = useState<Status | null>();
  const [revision, retry] = useState(0);
  useEffect(() => {
    let active = true;
    setStatus(undefined);
    invoke<Status>("server_status", { server: address })
      .then((s) => {
        if (active) setStatus(s);
      })
      .catch(() => {
        if (active) setStatus(null);
      });
    return () => {
      active = false;
    };
  }, [address, revision]);
  return (
    <div
      onContextMenu={(e) =>
        menu(e, [
          ["Подключиться", join, disabled],
          ["Скопировать адрес", () => navigator.clipboard.writeText(address)],
          ["Обновить пинг", () => retry(revision + 1)],
          ["Удалить сервер", remove],
        ])
      }
      className="flex items-center gap-2 py-2 border-t border-white/5"
    >
      <strong className="flex-1 truncate">{address}</strong>
      <span className="text-white/60 tabular-nums">
        {status === undefined
          ? "Проверяем…"
          : status === null
            ? "Нет ответа"
            : (status.online ?? "–") + " / " + (status.max ?? "–") + " · " + status.ms + " мс"}
      </span>
      <button
        className={btn}
        aria-label="Обновить пинг"
        disabled={status === undefined}
        onClick={() => retry(revision + 1)}
      >
        <RefreshCw size={14} />
      </button>
      <button className={btn} disabled={disabled} onClick={join}>
        Зайти сразу
      </button>
      <button className={btn} aria-label="Удалить сервер" onClick={remove}>
        <X size={14} />
      </button>
    </div>
  );
}

function Shot({ id, name, open }: { id: string; name: string; open: () => void }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let active = true;
    invoke<string>("instance_tool", { instanceId: id, action: "image", name })
      .then((data) => {
        if (active) setSrc(data);
      })
      .catch(() => {
        if (active) setSrc("error");
      });
    return () => {
      active = false;
    };
  }, [id, name]);
  return (
    <button
      className="overflow-hidden rounded-lg bg-black/20 text-xs cursor-pointer hover:bg-white/10"
      onClick={open}
    >
      {src && src !== "error" ? (
        <img src={src} alt={name} className="w-full max-h-[60vh] object-contain" />
      ) : src ? (
        "Снимок недоступен"
      ) : (
        "Загрузка…"
      )}
      <div className="p-2 truncate">{name}</div>
    </button>
  );
}

function date(name: string) {
  return new Date(
    name.replace(/^(....)(..)(..)(..)(..)(..)(...)$/, "$1-$2-$3T$4:$5:$6.$7Z"),
  ).toLocaleString();
}

export function InstanceTools({
  tab,
  onTab,
  children,
  instance,
  disabled,
  launch,
  changed,
}: {
  tab: InstanceTab;
  onTab: (tab: InstanceTab) => void;
  children: React.ReactNode;
  instance: Instance;
  disabled: boolean;
  launch: (instance: Instance, server?: string, mode?: string) => void;
  changed: () => void;
}) {
  const instanceId = instance.id;
  const prefix = useId();
  const key = "slate.servers." + instanceId;
  const [servers, setServers] = useState<string[]>(() => {
    try {
      const data = JSON.parse(localStorage.getItem(key) || "[]");
      return Array.isArray(data) ? data.filter((v) => typeof v === "string") : [];
    } catch {
      return [];
    }
  });
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [files, setFiles] = useState<string[]>([]);
  const [page, setPage] = useState(0);
  const [zoom, setZoom] = useState("");
  const [pending, setPending] = useState("");
  async function restore(name: string) {
    setError("");
    setMessage("");
    setBusy(true);
    try {
      setFiles(await invoke<string[]>("instance_tool", { instanceId, action: "restore", name }));
      setMessage("Миры восстановлены");
      setPending("");
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  const [loading, setLoading] = useState(tab === "backups" || tab === "gallery");
  useEffect(() => {
    if (tab !== "backups" && tab !== "gallery") return;
    let active = true;
    invoke<string[]>("instance_tool", { instanceId, action: tab })
      .then((list) => { if (active) setFiles(list); })
      .catch((e) => { if (active) setError(String(e)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [instanceId, tab]);
  function select(next: InstanceTab) {
    if (tab === next) return;
    onTab(next);
    setLoading(next === "backups" || next === "gallery");
    setMessage("");
    setError("");
    setFiles([]);
    setPage(0);
    setZoom("");
    setPending("");
  }
  function save(list: string[]) {
    try {
      localStorage.setItem(key, JSON.stringify(list));
      setServers(list);
      setAddress("");
      setError("");
    } catch {
      setError("Не удалось сохранить серверы");
    }
  }
  return (
    <section className="instance-tools text-[13px]">
      <div className="instance-tabs" role="tablist" aria-label="Разделы сборки">
        {tabs.map(([id, label, Icon], index) => (
          <button
            key={id}
            id={prefix + id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            aria-controls={prefix + "panel"}
            tabIndex={tab === id ? 0 : -1}
            disabled={busy}
            onClick={() => select(id)}
            onKeyDown={(e) => {
              const next = {
                ArrowLeft: (index + tabs.length - 1) % tabs.length,
                ArrowRight: (index + 1) % tabs.length,
                Home: 0,
                End: tabs.length - 1,
              }[e.key];
              if (next === undefined) return;
              e.preventDefault();
              const target = tabs[next][0];
              document.getElementById(prefix + target)?.focus({ preventScroll: true });
              select(target);
            }}
          >
            <Icon size={16} strokeWidth={1.6} aria-hidden />
            {label}
          </button>
        ))}
      </div>
      <div id={prefix + "panel"} role="tabpanel" aria-labelledby={prefix + tab} className="instance-panel">
        <div key={tab} className="animate-page-enter space-y-3">
          {(busy || loading) && (
            <span role="status" aria-label="Выполняется">
              <SlateSpinner />
            </span>
          )}
          {tab === "content" && children}
          {tab === "maintenance" && <Maintenance {...{ instance, disabled, changed, launch }} />}
          {tab === "servers" && (
            <>
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const host = address.trim().toLowerCase();
                  if (
                    !/^[a-z0-9_][a-z0-9._-]{0,252}(:[0-9]{1,5})?$/.test(host) ||
                    Number(host.split(":")[1] ?? 25565) < 1 ||
                    Number(host.split(":")[1]) > 65535
                  ) {
                    setError("Введите домен или IPv4 и порт от 1 до 65535");
                    return;
                  }
                  save([...new Set([...servers, host])]);
                }}
              >
                <input
                  className="ui-input flex-1"
                  placeholder="mc.example.org:25565"
                  aria-label="Адрес сервера"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                />
                <button className={btn}>Добавить сервер</button>
              </form>
              {!servers.length && <p className="text-[var(--text-secondary)]">Добавьте адрес сервера, чтобы заходить на него прямо из сборки.</p>}
              {servers.map((address) => (
                <ServerRow
                  key={address}
                  address={address}
                  disabled={disabled}
                  join={() => launch(instance, address)}
                  remove={() => save(servers.filter((v) => v !== address))}
                />
              ))}
            </>
          )}
          {tab === "backups" && (
            <>
              {!busy && !loading && <Worlds instanceId={instanceId} />}
              {!loading && !busy && <div className="instance-backups">
                <h3>Автоматические копии</h3>
                <p>Slate хранит пять последних копий. Если миры изменились, новая копия создаётся перед запуском игры или изменением модов.</p>
              </div>}
              {!busy && !loading && !error && !files.length && <p>Пока нет автоматических копий.</p>}
              {files.map((name) => (
                <div key={name} className="flex flex-wrap gap-2 items-center">
                  <span className="mr-auto">{date(name)}</span>
                  {pending === name && (
                    <>
                      <span>Заменить все миры этой сборки?</span>
                      <button className={btn} disabled={busy} onClick={() => setPending("")}>
                        Отмена
                      </button>
                    </>
                  )}
                  <button
                    className={btn}
                    disabled={disabled || busy}
                    onClick={() => (pending === name ? restore(name) : setPending(name))}
                  >
                    {pending === name ? "Заменить" : "Восстановить"}
                  </button>
                </div>
              ))}
            </>
          )}
          {tab === "gallery" && (
            <>
              {!loading && !error && !files.length && (
                <div className="instance-empty">
                  <Images size={24} strokeWidth={1.5} />
                  <strong>Пока нет скриншотов</strong>
                  <p>Нажмите <kbd>F2</kbd> в игре, и снимок появится здесь.</p>
                </div>
              )}
              {zoom ? (
                <div className="grid gap-2">
                  <button className={btn + " justify-self-start"} onClick={() => setZoom("")}>
                    К галерее
                  </button>
                  <Shot key={zoom} id={instanceId} name={zoom} open={() => setZoom("")} />
                </div>
              ) : !!files.length && (
                <div className="grid grid-cols-3 gap-3">
                  {files.slice(page * 6, page * 6 + 6).map((name) => (
                    <Shot key={name} name={name} id={instanceId} open={() => setZoom(name)} />
                  ))}
                </div>
              )}
              {!zoom && files.length > 6 && (
                <div className="flex items-center gap-3">
                  <button
                    className={btn}
                    aria-label="Назад"
                    disabled={!page}
                    onClick={() => setPage(page - 1)}
                  >
                    <ChevronLeft size={15} />
                  </button>
                  {page + 1} / {Math.ceil(files.length / 6)}
                  <button
                    className={btn}
                    aria-label="Далее"
                    disabled={(page + 1) * 6 >= files.length}
                    onClick={() => setPage(page + 1)}
                  >
                    <ChevronRight size={15} />
                  </button>
                </div>
              )}
            </>
          )}
          {(error || message) && (
            <div role="status" className="break-all">
              {error ? <span className="text-red-300">{error}</span> : message}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
