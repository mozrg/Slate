import { useText } from "../translate";
import { menu } from "./WorkspaceUI";
import { SlateSpinner } from "./SlateUI";
import { SlateDialog } from "./Dialog";
import { Maintenance } from "./Maintenance";
import { Worlds } from "./Worlds";
import { Lightbox } from "./Lightbox";
import { useState, useEffect, useId } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Wrench,
  Globe2,
  Package,
  Server,
  Images,
  PackageOpen,
  Ellipsis,
  Plus,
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
  const tr = useText();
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
    <SlateDialog title={tr("Экспорт сборки")} close={() => { if (!busy) close(); }}>
      <div className="flex items-center gap-2">
        <PackageOpen size={17} className="shrink-0 text-[var(--accent)]" />
        <strong className="truncate">{instance.name}</strong>
      </div>
      {path ? (
        <p role="status" className="break-all">{tr("Сохранено в")} {path}</p>
      ) : (
        <>
          <p>{tr("В архив войдут активные моды, ресурспаки и шейдеры в формате JAR и ZIP. Миры, аккаунты и настройки останутся на компьютере.")}</p>
          <p className="text-[var(--text-secondary)]">{tr("Перед отправкой проверьте права на распространение файлов.")}</p>
          {error && <p role="alert" className="break-words text-red-300">{error}</p>}
        </>
      )}
      <div className="flex justify-end gap-2">
        <button className="ui-btn" disabled={busy} onClick={close}>{path ? tr("Готово") : tr("Отмена")}</button>
        {!path && <button autoFocus className="ui-btn-primary" disabled={busy} onClick={save}>
          {busy && <SlateSpinner />} {tr("Сохранить .mrpack")}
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
  const tr = useText();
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
  function options(e: React.MouseEvent) {
    menu(e, [
      [tr("Скопировать адрес"), () => navigator.clipboard.writeText(address)],
      [tr("Обновить пинг"), () => retry(revision + 1), status === undefined],
      [tr("Подключиться"), join, disabled],
      [tr("Удалить сервер"), remove],
    ]);
  }
  return (
    <div onContextMenu={options} className="instance-item">
      <span className="server-dot" data-state={status === undefined ? "loading" : status ? "online" : "offline"} />
      <span className="min-w-0 flex-1 truncate" data-hint={address}>{address}</span>
      <span className="item-meta">
        {status === undefined ? tr("Проверяем…") : status === null ? tr("Нет ответа")
          : (status.online ?? "–") + " / " + (status.max ?? "–") + " · " + status.ms + tr(" мс")}
      </span>
      <button className={btn} disabled={disabled} onClick={join}>{tr("Войти")}</button>
      <button className="instance-icon-action" aria-label={tr("Действия · ") + address}
        aria-haspopup="menu" onClick={options}><Ellipsis size={16} /></button>
    </div>
  );
}

function Shot({ id, name, open }: { id: string; name: string; open: (name: string) => void }) {
  const tr = useText();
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
      className="instance-shot"
      aria-label={name}
      disabled={!src || src === "error"}
      onClick={() => open(name)}
    >
      {src && src !== "error" ? (
        <img src={src} alt="" />
      ) : src ? tr("Снимок недоступен") : <SlateSpinner />}
      <span className="truncate">{name}</span>
    </button>
  );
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
  const tr = useText();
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
  const [adding, setAdding] = useState(false);
  const [files, setFiles] = useState<string[]>([]);
  const [page, setPage] = useState(0);
  const [zoom, setZoom] = useState("");
  const [loading, setLoading] = useState(tab === "gallery");
  useEffect(() => {
    if (tab !== "gallery") return;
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
    setLoading(next === "gallery");
    setError("");
    setFiles([]);
    setPage(0);
    setZoom("");
    setAdding(false);
  }
  function save(list: string[]) {
    try {
      localStorage.setItem(key, JSON.stringify(list));
      setServers(list);
      setAdding(false);
      setAddress("");
      setError("");
    } catch {
      setError(tr("Не удалось сохранить серверы"));
    }
  }
  return (
    <section className="instance-tools text-[13px]">
      <div className="instance-tabs" role="tablist" aria-label={tr("Разделы сборки")}>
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
            {tr(label)}
          </button>
        ))}
      </div>
      <div id={prefix + "panel"} role="tabpanel" aria-labelledby={prefix + tab} className="instance-panel">
        <div key={tab} className="animate-page-enter space-y-3">
          {loading && (
            <span role="status" aria-label={tr("Выполняется")}>
              <SlateSpinner />
            </span>
          )}
          {tab === "content" && children}
          {tab === "maintenance" && <Maintenance {...{ instance, disabled, changed, launch }} />}
          {tab === "servers" && (
            <>
              {servers.length > 0 && !adding ? (
                <div className="flex items-center justify-between">
                  <span className="item-meta">{tr("Сохранено ·")} {servers.length}</span>
                  <button className={btn} onClick={() => setAdding(true)}><Plus size={14} /> {tr("Добавить сервер")}</button>
                </div>
              ) : <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const host = address.trim().toLowerCase();
                  if (
                    !/^[a-z0-9_][a-z0-9._-]{0,252}(:[0-9]{1,5})?$/.test(host) ||
                    Number(host.split(":")[1] ?? 25565) < 1 ||
                    Number(host.split(":")[1]) > 65535
                  ) {
                    setError(tr("Введите домен или IPv4 и порт от 1 до 65535"));
                    return;
                  }
                  save([...new Set([...servers, host])]);
                }}
              >
                <input
                  autoFocus={adding}
                  className="ui-input flex-1"
                  placeholder="mc.example.org:25565"
                  aria-label={tr("Адрес сервера")}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                />
                <button className={btn}>{tr("Добавить сервер")}</button>
                {adding && <button type="button" className="instance-icon-action" aria-label={tr("Отмена")}
                  onClick={() => { setAdding(false); setAddress(""); setError(""); }}><X size={15} /></button>}
              </form>}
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
            <Worlds instanceId={instanceId} busy={busy} onBusy={setBusy} disabled={disabled} />
          )}
          {tab === "gallery" && (
            <>
              {!loading && !error && !files.length && (
                <div className="instance-empty">
                  <Images size={24} strokeWidth={1.5} />
                  <strong>{tr("Пока нет скриншотов")}</strong>
                  <p>{tr("Нажмите")} <kbd>F2</kbd> {tr("в игре, и снимок появится здесь.")}</p>
                </div>
              )}
              {zoom && <Lightbox images={files} start={files.indexOf(zoom)} close={() => setZoom("")}
                load={name => invoke<string>("instance_tool", { instanceId, action: "image", name })} />}
              {!!files.length && (
                <div className="instance-shots">
                  {files.slice(page * 6, page * 6 + 6).map((name) => (
                    <Shot key={name} name={name} id={instanceId} open={setZoom} />
                  ))}
                </div>
              )}
              {files.length > 6 && (
                <div className="flex justify-center items-center gap-3 item-meta">
                  <button
                    className={btn}
                    aria-label={tr("Назад")}
                    disabled={!page}
                    onClick={() => setPage(page - 1)}
                  >
                    <ChevronLeft size={15} />
                  </button>
                  {page + 1} / {Math.ceil(files.length / 6)}
                  <button
                    className={btn}
                    aria-label={tr("Далее")}
                    disabled={(page + 1) * 6 >= files.length}
                    onClick={() => setPage(page + 1)}
                  >
                    <ChevronRight size={15} />
                  </button>
                </div>
              )}
            </>
          )}
          {error && <p role="alert" className="break-all text-red-300">{error}</p>}
        </div>
      </div>
    </section>
  );
}
