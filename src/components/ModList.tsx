import { useText } from "../translate";
import { askConfirm, SlateDialog } from "./Dialog";
import { api, isTauri } from "../api";
import { InstalledIcon } from "./Cover";
import React, { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { LockKeyhole, Trash2, ArrowUpCircle, Power, PowerOff, RefreshCw, Ellipsis, Search, ListFilter, X, Check } from "lucide-react";
import { InstalledMod as Mod } from "../types";
import { formatBytes } from "../utils/format";
import { SlateSpinner, SlateSwitch } from "./SlateUI";
import { rangeSelection, menu, base, intensity, pins, useSession, useScroll } from "./WorkspaceUI";

type Detail = {
  file: string;
  id: string;
  next?: string;
  version: string;
  notes?: string;
  incompatible: boolean;
  rollback: boolean;
};
type Actions = {
  select: (e: React.MouseEvent, index: number, toggle?: boolean) => void;
  change: (items: Mod[], remove?: boolean) => void;
  context: (e: React.MouseEvent, m: Mod) => void;
  info: (m: Mod) => void;
};
const height = 48;
const filters = {
  all: "Все моды",
  off: "Отключённые",
  bad: "Несовместимые",
  updates: "Есть обновление",
} as const;

export function FileName({ item, enabled = item.enabled }: { item: Mod; enabled?: boolean }) {
  return (
    <div className="file-name" data-enabled={enabled}
      data-hint={[item.fileName, item.version, formatBytes(item.sizeBytes), item.source].filter(Boolean).join(" · ")}>
      <span className="truncate">{item.name}</span>
      {item.version && <small className="truncate">{item.version}</small>}
    </div>
  );
}

export function FileSearch({ value, label, onChange, children }: {
  value: string;
  label: string;
  onChange: (value: string) => void;
  children?: React.ReactNode;
}) {
  const tr = useText();
  return (
    <div className="file-search">
      <Search size={15} aria-hidden />
      <input aria-label={label} placeholder={label} value={value}
        onChange={(e) => onChange(e.target.value)} />
      {value && <button className="instance-icon-action" aria-label={tr("Очистить поиск")} onClick={() => onChange("")}>
        <X size={14} />
      </button>}
      {children}
    </div>
  );
}

const Row = memo(function Row({
  instanceId,
  m,
  index,
  selected,
  locked,
  pending,
  detail,
  actions,
}: {
  instanceId: string;
  m: Mod;
  index: number;
  selected: boolean;
  locked: boolean;
  pending: boolean;
  detail?: Detail;
  actions: React.RefObject<Actions | null>;
}) {
  const tr = useText();
  const ref = useRef<HTMLDivElement>(null);
  const old = useRef<number>(undefined);
  useLayoutEffect(() => {
    const factor = intensity(),
      dy = old.current === undefined ? 6 * factor : (old.current - index) * height;
    if (factor && dy)
      ref.current?.animate(
        [
          { translate: "0 " + dy + "px", opacity: old.current === undefined ? 0 : 1 },
          { translate: "0 0", opacity: 1 },
        ],
        { duration: 180 * factor, easing: "ease-out" },
      );
    old.current = index;
  }, [index]);
  return (
    <div
      ref={ref}
      style={{ top: index * height }}
      role="option"
      aria-selected={selected}
      onContextMenu={(e) => actions.current?.context(e, m)}
      onClick={(e) => actions.current?.select(e, index)}
      className="file-row absolute inset-x-0 select-none cursor-pointer"
    >
      <button type="button" className="file-check" aria-pressed={selected}
        aria-label={tr("Выбрать · ") + m.name}
        onClick={(e) => {
          e.stopPropagation();
          actions.current?.select(e, index, true);
        }}>
        <InstalledIcon instanceId={instanceId} item={m} />
        <span>{selected && <Check size={14} />}</span>
      </button>
      <FileName item={m} />
      {detail?.incompatible && <span className="text-orange-300">{tr("Несовместим")}</span>}
      <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
        {locked && <LockKeyhole size={13} />}
        {detail?.next && (
          <button
            className="file-update"
            title={tr("Что изменилось · ") + detail.next}
            onClick={() => actions.current?.info(m)}
          >
            <ArrowUpCircle size={16} className="text-[var(--accent)]" />
            <span className="truncate">{detail.next}</span>
          </button>
        )}
        <button
          className="instance-icon-action row-more"
          aria-label={tr("Действия · ") + m.name}
          aria-haspopup="menu"
          onClick={(e) => actions.current?.context(e, m)}
        >
          <Ellipsis size={16} />
        </button>
        <SlateSwitch
          checked={m.enabled}
          disabled={pending}
          onChange={() => actions.current?.change([m])}
          ariaLabel={m.name}
        />
      </div>
    </div>
  );
});
export function ModList({
  id,
  disabled = false,
  items,
  changed,
  replace,
  picker,
  add,
  openFolder,
  dependencies,
}: {
  picker?: React.ReactNode;
  add?: React.ReactNode;
  openFolder?: () => void;
  dependencies?: () => void;
  id: string;
  disabled?: boolean;
  items: Mod[];
  changed: (force: boolean) => void;
  replace: (items: Mod[]) => void;
}) {
  const tr = useText();
  const [query, search] = useSession("q:" + id, ""),
    [filter, filterBy] = useSession<keyof typeof filters>("filter:" + id, "all");
  const [selected, select] = useState(new Set<string>()),
    anchor = useRef("");
  const [locks, lock] = useState(() => pins(id));
  const [details, setDetails] = useState<Record<string, Detail>>({});
  const [notes, show] = useState<Detail>();
  const [error, tell] = useState(""),
    [busy, setBusy] = useState(false);
  const checked = useRef(false);
  const [pending, setPending] = useState(new Set<string>());
  const [top, scroll] = useState(() => Number(sessionStorage.getItem("mods:" + id)) || 0);
  const box = useScroll("mods:" + id, filter === "all" || filter === "off" || !!Object.keys(details).length);
  const actions = useRef<Actions | null>(null);
  const name = (m: Mod) => base(m.fileName);
  const visible = useMemo(
    () =>
      items.filter((m) => {
        const d = details[name(m)];
        return (
          (filter === "all" ||
            (filter === "updates" && d?.next) ||
            (filter === "bad" && d?.incompatible) ||
            (filter === "off" && !m.enabled)) &&
          (m.name + " " + m.fileName).toLowerCase().includes(query.trim().toLowerCase())
        );
      }),
    [items, query, filter, details],
  );
  const chosen = useMemo(() => visible.filter((m) => selected.has(name(m))), [visible, selected]);
  const start = Math.max(0, Math.min(visible.length - 7, Math.floor(top / height)) - 3);
  const queue = useRef(Promise.resolve()),
    count = useRef(0),
    reconcile = useRef(false);
  const latest = useRef(items);
  latest.current = items;
  async function change(rows: Mod[], remove = false) {
    if (disabled || !rows.length || busy || rows.some((m) => pending.has(name(m)))) return;
    if (remove && !(await askConfirm(tr("Переместить в корзину модов: ") + rows.length + "?", tr("В корзину"), true))) return;
    const keys = new Set(rows.map(name));
    setPending((p) => new Set([...p, ...keys]));
    tell("");
    const next = remove
      ? items.filter((m) => !keys.has(name(m)))
      : items.map((m) =>
          keys.has(name(m))
            ? { ...m, enabled: !m.enabled, fileName: name(m) + (m.enabled ? ".disabled" : "") }
            : m,
        );
    latest.current = next;
    replace(next);
    count.current++;
    queue.current = queue.current.then(async () => {
      try {
        const errors = isTauri()
          ? await invoke<string[]>("change_mods", {
              instanceId: id,
              files: rows.map((m) => m.fileName),
              remove,
            })
          : await Promise.all(
              rows.map((m) =>
                remove
                  ? api.deleteInstalledContent(id, "mod", m.fileName)
                  : api.toggleInstalledContent(id, "mod", m.fileName),
              ),
            ).then(() => []);
        if (errors.length) throw Error(errors.join(", "));
      } catch (e) {
        reconcile.current = true;
        tell(String(e));
        const restored = [...latest.current.filter((m) => !keys.has(name(m))), ...rows].sort((a, b) =>
          a.name.localeCompare(b.name),
        );
        latest.current = restored;
        replace(restored);
      } finally {
        setPending((p) => new Set([...p].filter((k) => !keys.has(k))));
        if (!--count.current) {
          changed(reconcile.current);
          reconcile.current = false;
        }
      }
    });
  }
  async function check(apply = false, rows?: Mod[], rollback?: string) {
    if (busy || count.current || (apply && disabled)) return;
    setBusy(true);
    tell("");
    show(undefined);
    try {
      const result = await invoke<{ details: Detail[]; changes: string[]; unknown: number }>("mod_updates", {
        instanceId: id,
        apply,
        selected: rows?.map((m) => m.fileName),
        pinned: pins(id),
        rollback,
      });
      if (apply) {
        changed(true);
        setDetails({});
        select(new Set());
        filterBy("all");
        tell(tr("Изменено модов: ") + result.changes.length);
      } else {
        setDetails(Object.fromEntries(result.details.map((d) => [base(d.file), d])));
        tell(tr("Обновлений: ") + result.changes.length + tr(" · Не распознано: ") + result.unknown);
      }
    } catch (e) {
      tell(String(e));
    } finally {
      setBusy(false);
    }
  }
  React.useEffect(() => {
    if (!checked.current && (filter === "bad" || filter === "updates")) {
      checked.current = true;
      void check();
    }
  }, []);
  actions.current = {
    select(e, i, toggle = false) {
      const keys = visible.map(name);
      const single = selected.size === 1 && selected.has(keys[i]);
      const additive = e.ctrlKey || e.metaKey || (!e.shiftKey && (toggle || single));
      select(rangeSelection(keys, selected, anchor.current, i, additive, e.shiftKey));
      if (!e.shiftKey || !keys.includes(anchor.current)) anchor.current = keys[i];
    },
    change,
    info: (m) => show(details[name(m)]),
    context(e, m) {
      const k = name(m),
        d = details[k],
        fixed = locks.includes(k);
      const required: string[] = JSON.parse(localStorage.getItem("required:" + id) || "[]");
      menu(e, [
        [
          required.includes(k) ? tr("Снять требование сервера") : tr("Обязателен для сервера"),
          () =>
            localStorage.setItem(
              "required:" + id,
              JSON.stringify(required.includes(k) ? required.filter((n) => n !== k) : [...required, k]),
            ),
        ],
        [m.enabled ? tr("Отключить") : tr("Включить"), () => change([m]), disabled || busy || pending.has(k)],
        [
          fixed ? tr("Снять фиксацию") : tr("Зафиксировать версию"),
          () => {
            const next = fixed ? locks.filter((l) => l !== k) : [...locks, k];
            localStorage.setItem("pins:" + id, JSON.stringify(next));
            lock(next);
            setDetails({});
          },
          busy,
        ],
        [tr("Проверить обновления"), () => check(), busy],
        ...(d?.next ? [[tr("Что изменилось"), () => show(d)] as [string, () => void]] : []),
        [tr("Обновить"), () => check(true, [m]), fixed || disabled || busy],
        [
          tr("Откатить версию"),
          async () => {
            if (await askConfirm(tr("Вернуть предыдущую версию ") + m.name + "?", tr("Вернуть"))) void check(true, [m], m.fileName);
          },
          fixed || disabled || busy || d?.rollback === false,
        ],
        [tr("В корзину"), () => change([m], true), disabled || busy || pending.has(k)],
      ]);
    },
  };
  const available = items.filter((m) => details[name(m)]?.next && !locks.includes(name(m)));
  function reset() {
    select(new Set());
    anchor.current = "";
    if (box.current) box.current.scrollTop = 0;
    scroll(0);
  }
  const waiting = busy || !!pending.size;
  const blocked = disabled || waiting;
  const chooseAll = () => select(new Set(visible.map(name)));
  function clearSelection() {
    anchor.current = "";
    select(new Set());
  }
  const filterLabel = tr(filters[filter] ?? filters.all);
  return (
    <div className="space-y-2 text-xs" onKeyDown={(e) => {
      if (e.key === "Escape" && chosen.length) clearSelection();
    }}>
      {chosen.length ? (
        <div className="instance-content-bar file-selection">
          <button className="instance-icon-action" title={tr("Снять выделение")} aria-label={tr("Снять выделение")} onClick={clearSelection}>
            <X size={16} />
          </button>
          <span className="mr-auto text-[13px]">{tr("Выбрано ·")} {chosen.length}</span>
          {chosen.length < visible.length && <button className="ui-btn" onClick={chooseAll}>{tr("Выбрать все")}</button>}
          {([
            [tr("Включить"), Power, () => change(chosen.filter((m) => !m.enabled)), chosen.every((m) => m.enabled)],
            [tr("Отключить"), PowerOff, () => change(chosen.filter((m) => m.enabled)), chosen.every((m) => !m.enabled)],
            [tr("Обновить"), RefreshCw, () => check(true, chosen), false],
            [tr("В корзину"), Trash2, () => change(chosen, true), false],
          ] as const).map(([label, Icon, onClick, inactive]) => (
            <button key={label} className="instance-icon-action" title={label} aria-label={label}
              disabled={blocked || inactive} onClick={onClick}><Icon size={16} /></button>
          ))}
        </div>
      ) : (
        <div className="instance-content-bar">
          {picker}
          <FileSearch value={query} label={tr("Поиск модов")} onChange={(value) => { search(value); reset(); }}>
            <button className="instance-icon-action" title={tr("Фильтр · ") + filterLabel} aria-label={tr("Фильтр · ") + filterLabel}
              aria-haspopup="menu" data-active={filter !== "all"} onClick={(e) => menu(e,
                (Object.keys(filters) as (keyof typeof filters)[]).map((key) => [
                  (filter === key ? "✓ " : "") + tr(filters[key]),
                  () => {
                    filterBy(key);
                    reset();
                    if (key === "bad" || key === "updates") void check();
                  },
                  (key === "bad" || key === "updates") && waiting,
                ]),
              )}>
              <ListFilter size={16} />
            </button>
          </FileSearch>
          {add}
          <button className="instance-icon-action" aria-label={tr("Действия с модами")} title={tr("Действия с модами")}
            aria-haspopup="menu" onClick={(e) => menu(e, [
              [tr("Проверить обновления"), () => check(), waiting],
              [tr("Выбрать все"), chooseAll, !visible.length],
              ...(dependencies ? [[tr("Зависимости модов"), dependencies] as [string, () => void]] : []),
              ...(openFolder ? [[tr("Папка модов"), openFolder] as [string, () => void]] : []),
            ])}>
            <Ellipsis size={18} />
          </button>
        </div>
      )}
      {(busy || error || available.length > 0 || filter !== "all") && (
        <div className="file-status" role="status">
          {filter !== "all" && <button className="file-update" onClick={() => { filterBy("all"); reset(); }}>
            {filterLabel} <X size={13} />
          </button>}
          {busy ? <><SlateSpinner /> {tr("Проверка Modrinth…")}</> : <>
            {error && <span className="break-words min-w-0">{error}</span>}
            {!!available.length && <button className="file-update ml-auto"
              disabled={blocked} onClick={() => check(true, available)}>{tr("Обновить все ·")} {available.length}</button>}
            {error && <button aria-label={tr("Скрыть сообщение")} onClick={() => tell("")}><X size={14} /></button>}
          </>}
        </div>
      )}
      {notes && (
        <SlateDialog title={notes.version + " → " + notes.next} close={() => show(undefined)}>
          <p className="whitespace-pre-wrap break-words">{notes.notes || tr("Автор не указал изменения")}</p>
        </SlateDialog>
      )}
      <div
        role="listbox"
        aria-multiselectable
        ref={box}
        onScroll={(e) => scroll(e.currentTarget.scrollTop)}
        className="overflow-y-auto max-h-[336px]"
      >
        <div className="relative" style={{ height: visible.length * height }}>
          {visible.slice(start, start + 14).map((m, i) => (
            <Row
              instanceId={id}
              key={name(m)}
              m={m}
              index={start + i}
              locked={locks.includes(name(m))}
              pending={disabled || busy || pending.has(name(m))}
              selected={selected.has(name(m))}
              detail={details[name(m)]}
              actions={actions}
            />
          ))}
        </div>
        {!visible.length && !busy && <p className="p-4 text-white/50">{tr("Ничего не найдено")}</p>}
      </div>
    </div>
  );
}
