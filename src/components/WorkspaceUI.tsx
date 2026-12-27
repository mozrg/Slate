import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

type Action = [string, () => void, boolean?];
type Menu = { x: number; y: number; actions: Action[]; trigger?: HTMLElement };
export function menu(e: React.MouseEvent, actions: Action[]) {
  e.preventDefault();
  e.stopPropagation();
  const trigger = e.currentTarget instanceof HTMLButtonElement && e.currentTarget.ariaHasPopup === "menu"
    ? e.currentTarget : undefined;
  const rect = trigger?.getBoundingClientRect();
  window.dispatchEvent(
    new CustomEvent<Menu>("slate-menu", {
      detail: { x: rect?.left ?? e.clientX, y: rect ? rect.bottom + 5 : e.clientY, actions, trigger },
    }),
  );
}
export function Overlays() {
  const [popup, set] = useState<Menu>();
  const [hint, show] = useState<{ x: number; y: number; text: string }>();
  useEffect(() => {
    let timer: number | undefined;
    const close = () => {
      set(undefined);
      hide();
    };
    const open = (e: Event) => {
      hide();
      set((e as CustomEvent<Menu>).detail);
    };
    const hide = () => {
      clearTimeout(timer);
      show(undefined);
    };
    const hover = (e: PointerEvent) => {
      const el = (e.target as Element).closest<HTMLElement>("[title],[data-hint]");
      if (!el) return;
      if (el.title) {
        el.dataset.hint = el.title;
        el.removeAttribute("title");
      }
      const text = el.dataset.hint;
      if (text) timer = window.setTimeout(() => show({ x: e.clientX, y: e.clientY, text }), 450);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("slate-menu", open);
    window.addEventListener("keydown", key);
    window.addEventListener("blur", close);
    window.addEventListener("scroll", close, true);
    document.addEventListener("pointerover", hover);
    document.addEventListener("pointerout", hide);
    document.addEventListener("pointerdown", hide);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("slate-menu", open);
      window.removeEventListener("keydown", key);
      window.removeEventListener("blur", close);
      window.removeEventListener("scroll", close, true);
      document.removeEventListener("pointerover", hover);
      document.removeEventListener("pointerout", hide);
      document.removeEventListener("pointerdown", hide);
    };
  }, []);
  return createPortal(
    <>
      {hint && (
        <div
          role="tooltip"
          className="fixed z-[9999] max-w-60 pointer-events-none rounded-lg bg-[var(--bg-raised)] border border-white/10 shadow-xl px-3 py-2 text-xs"
          style={{
            left: Math.max(4, Math.min(innerWidth - 248, hint.x)),
            top: Math.max(4, Math.min(innerHeight - 70, hint.y + 16)),
          }}
        >
          {hint.text}
        </div>
      )}
      {popup && (
        <div
          className="fixed inset-0 z-[9998]"
          onPointerDown={() => set(undefined)}
          onContextMenu={(e) => {
            e.preventDefault();
            set(undefined);
          }}
        >
          <div
            role="menu"
            onKeyDown={(e) => {
              if (e.key === "Escape") popup.trigger?.focus({ preventScroll: true });
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                const items = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>("button:enabled"));
                if (!items.length) return;
                const index = items.indexOf(document.activeElement as HTMLButtonElement);
                items[(index + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].focus();
              }
            }}
            className="absolute w-56 p-1.5 rounded-xl border border-white/10 bg-[var(--bg-card)] shadow-xl animate-popover-up"
            style={{
              left: Math.max(4, Math.min(innerWidth - 232, popup.x)),
              top: Math.max(4, Math.min(innerHeight - 24 - popup.actions.length * 36, popup.y)),
            }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            {popup.actions.map(([label, action, disabled], i) => (
              <button
                autoFocus={!i}
                role="menuitem"
                className="block h-9 px-3 text-left w-full rounded-lg text-[13px] hover:bg-white/10 disabled:opacity-40 cursor-pointer"
                key={label}
                disabled={disabled}
                onClick={() => {
                  set(undefined);
                  popup.trigger?.focus({ preventScroll: true });
                  action();
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
    </>,
    document.body,
  );
}
export function Skeleton() {
  return (
    <div aria-busy="true" className="skeleton-delayed"><div className="grid gap-2 animate-pulse">
      {[86, 70, 94, 62].map((w) => (
        <div key={w} className="h-12 flex items-center gap-3 px-3 bg-white/[.025] rounded-lg">
          <div className="size-8 bg-white/5 rounded-lg" />
          <div className="flex-1">
            <div className="h-2.5 bg-white/10 rounded" style={{ width: w / 2 + "%" }} />
            <div className="h-2 bg-white/5 rounded mt-2 w-1/4" />
          </div>
        </div>
      ))}
    </div></div>
  );
}
export function useSession<T>(key: string, initial: T) {
  const [value, set] = useState<T>(() => JSON.parse(sessionStorage.getItem(key) ?? "null") ?? initial);
  useEffect(() => sessionStorage.setItem(key, JSON.stringify(value)), [key, value]);
  return [value, set] as const;
}
export function useScroll(key: string, ready = true) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !ready) return;
    el.scrollTop = Number(sessionStorage.getItem(key)) || 0;
    const save = () => sessionStorage.setItem(key, String(el.scrollTop));
    el.addEventListener("scroll", save);
    return () => el.removeEventListener("scroll", save);
  }, [key, ready]);
  return ref;
}
export const pins = (id: string): string[] => JSON.parse(localStorage.getItem("pins:" + id) || "[]");
export const base = (name: string) => name.replace(/\.disabled$/, "");
export function intensity() {
  return document.documentElement.dataset.motion === "off" ||
    matchMedia("(prefers-reduced-motion: reduce)").matches
    ? 0
    : Number(document.documentElement.dataset.strength ?? 1);
}

export function rangeSelection(
  keys: string[],
  selected: Set<string>,
  anchor: string,
  index: number,
  ctrl: boolean,
  shift: boolean,
) {
  const result = ctrl ? new Set(selected) : new Set<string>();
  const from = keys.indexOf(anchor);
  if (shift && from >= 0)
    keys.slice(Math.min(index, from), Math.max(index, from) + 1).forEach((key) => result.add(key));
  else if (result.has(keys[index])) result.delete(keys[index]);
  else result.add(keys[index]);
  return result;
}
