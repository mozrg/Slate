import { askConfirm } from "./Dialog";
import { api, isTauri } from "../api";
import { InstalledIcon } from "./Cover";
import React, { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { LockKeyhole, Trash2, ArrowUpCircle, Power, PowerOff, RefreshCw } from "lucide-react";
import { InstalledMod as Mod } from "../types";
import { formatBytes } from "../utils/format";
import { SlateSelect, SlateSwitch } from "./SlateUI";
import { rangeSelection, menu, base, intensity, pins, useSession, useScroll } from "./WorkspaceUI";
import { btn } from "./Friends";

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
  select: (e: React.MouseEvent, index: number) => void;
  change: (items: Mod[], remove?: boolean) => void;
  context: (e: React.MouseEvent, m: Mod) => void;
  info: (m: Mod) => void;
};
const height = 56;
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
      className="absolute inset-x-0 h-[52px] rounded-lg flex gap-2 items-center px-2 select-none cursor-pointer hover:bg-white/5 aria-selected:bg-[color-mix(in_srgb,var(--accent)_14%,transparent)]"
    >
      <InstalledIcon
        key={m.fileName + ":" + m.sizeBytes + ":" + m.iconUrl}
        instanceId={instanceId}
        item={m}
      />
      <div className="min-w-0 flex-1">
        <div className={"truncate text-[13px] " + (m.enabled ? "" : "opacity-50 line-through")}>{m.name}</div>
        <div className="truncate text-[11px] text-white/50">
          {m.version} · {formatBytes(m.sizeBytes)} · {m.source}
          {detail?.incompatible && <span className="text-orange-300"> · Несовместим</span>}
        </div>
      </div>
      <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
        {locked && <LockKeyhole size={13} />}
        {detail?.next && (
          <button
            className="instance-action update-ready"
            title={"Что изменилось · " + detail.next}
            onClick={() => actions.current?.info(m)}
          >
            <ArrowUpCircle size={16} className="text-[var(--accent)]" />
            {detail.next}
          </button>
        )}
        <SlateSwitch
          checked={m.enabled}
          disabled={pending}
          onChange={() => actions.current?.change([m])}
          ariaLabel={m.name}
        />
        <button
          disabled={pending}
          className="p-1 text-white/50 hover:text-red-400"
          aria-label="Удалить"
          onClick={() => actions.current?.change([m], true)}
        >
          <Trash2 size={14} />
        </button>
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
}: {
  id: string;
  disabled?: boolean;
  items: Mod[];
  changed: (force: boolean) => void;
  replace: (items: Mod[]) => void;
}) {
  const [query, search] = useSession("q:" + id, ""),
    [filter, filterBy] = useSession("filter:" + id, "all");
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
  const start = Math.max(0, Math.min(visible.length - 6, Math.floor(top / height)) - 3);
  const queue = useRef(Promise.resolve()),
    count = useRef(0),
    reconcile = useRef(false);
  const latest = useRef(items);
  latest.current = items;
  async function change(rows: Mod[], remove = false) {
    if (disabled || !rows.length || busy || rows.some((m) => pending.has(name(m)))) return;
    if (remove && !(await askConfirm("Переместить в корзину модов: " + rows.length + "?", "В корзину", true))) return;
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
        tell("Изменено модов: " + result.changes.length);
      } else {
        setDetails(Object.fromEntries(result.details.map((d) => [base(d.file), d])));
        tell("Обновлений: " + result.changes.length + " · Не распознано: " + result.unknown);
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
    select(e, i) {
      const keys = visible.map(name);
      select(rangeSelection(keys, selected, anchor.current, i, e.ctrlKey || e.metaKey, e.shiftKey));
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
          required.includes(k) ? "Снять требование сервера" : "Обязателен для сервера",
          () =>
            localStorage.setItem(
              "required:" + id,
              JSON.stringify(required.includes(k) ? required.filter((n) => n !== k) : [...required, k]),
            ),
        ],
        [m.enabled ? "Отключить" : "Включить", () => change([m]), disabled || busy || pending.has(k)],
        [
          fixed ? "Снять фиксацию" : "Зафиксировать версию",
          () => {
            const next = fixed ? locks.filter((l) => l !== k) : [...locks, k];
            localStorage.setItem("pins:" + id, JSON.stringify(next));
            lock(next);
            setDetails({});
          },
          busy,
        ],
        ["Проверить обновления", () => check(), busy],
        ...(d?.next ? [["Что изменилось", () => show(d)] as [string, () => void]] : []),
        ["Обновить", () => check(true, [m]), fixed || disabled || busy],
        [
          "Откатить версию",
          async () => {
            if (await askConfirm("Вернуть предыдущую версию " + m.name + "?", "Вернуть")) void check(true, [m], m.fileName);
          },
          fixed || disabled || busy || d?.rollback === false,
        ],
        ["В корзину", () => change([m], true), disabled || busy || pending.has(k)],
      ]);
    },
  };
  const available = items.filter((m) => details[name(m)]?.next && !locks.includes(name(m)));
  function reset() {
    select(new Set());
    if (box.current) box.current.scrollTop = 0;
    scroll(0);
  }
  return (
    <div className="space-y-2 text-xs">
      <div className="flex gap-2 flex-wrap">
        <input
          aria-label="Поиск модов"
          placeholder="Поиск модов"
          className="min-w-36 h-9 flex-1 px-3 rounded-lg bg-black/20"
          value={query}
          onChange={(e) => {
            search(e.target.value);
            reset();
          }}
        />
        <SlateSelect
          size="sm"
          value={filter}
          options={[
            { value: "all", label: "Установленные" },
            { value: "off", label: "Отключённые" },
            { value: "bad", label: "Несовместимые" },
            { value: "updates", label: "Есть обновление" },
          ]}
          onChange={(v) => {
            filterBy(v);
            reset();
            if (v === "bad" || v === "updates") void check();
          }}
        />
        <button className="instance-action" disabled={busy || !!pending.size} onClick={() => check()}>
          <RefreshCw size={14} />
          Проверить обновления
        </button>
        {!!available.length && (
          <button
            className="instance-action update-ready"
            disabled={disabled || busy || !!pending.size}
            onClick={() => check(true, available)}
          >
            Обновить все · {available.length}
          </button>
        )}
      </div>
      <div className="flex gap-1 items-center h-9">
        <button className={btn} onClick={() => select(new Set(chosen.length ? [] : visible.map(name)))}>
          {chosen.length ? "Снять · " + chosen.length : "Выбрать все"}
        </button>
        {chosen.length ? (
          <>
            <button
              title="Отключить выбранные"
              aria-label="Отключить выбранные"
              className={btn + " !px-2"}
              disabled={disabled || busy || !!pending.size}
              onClick={() => change(chosen.filter((m) => m.enabled))}
            >
              <PowerOff size={15} />
            </button>
            <button
              title="Включить выбранные"
              aria-label="Включить выбранные"
              className={btn + " !px-2"}
              disabled={disabled || busy || !!pending.size}
              onClick={() => change(chosen.filter((m) => !m.enabled))}
            >
              <Power size={15} />
            </button>
            <button
              title="Обновить выбранные"
              aria-label="Обновить выбранные"
              className={btn + " !px-2"}
              disabled={disabled || busy || !!pending.size}
              onClick={() => check(true, chosen)}
            >
              <RefreshCw size={15} />
            </button>
            <button
              title="В корзину"
              aria-label="В корзину"
              className={btn + " !px-2 hover:text-red-400"}
              disabled={disabled || busy || !!pending.size}
              onClick={() => change(chosen, true)}
            >
              <Trash2 size={15} />
            </button>
          </>
        ) : (
          <span className="text-white/45">Ctrl / Shift · ПКМ</span>
        )}
      </div>
      {busy
        ? "Проверка Modrinth…"
        : error && (
            <p role="status" className="break-words text-white/70">
              {error}
            </p>
          )}
      {notes && (
        <div className="p-3 bg-white/5 rounded-lg">
          <button className="float-right" onClick={() => show(undefined)}>
            Закрыть
          </button>
          <b>
            {notes.version} → {notes.next}
          </b>
          <p className="max-h-40 overflow-auto whitespace-pre-wrap break-words mt-2">
            {notes.notes || "Автор не указал изменения"}
          </p>
        </div>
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
        {!visible.length && !busy && <p className="p-4 text-white/50">Ничего не найдено</p>}
      </div>
    </div>
  );
}
