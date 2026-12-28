import { useText } from "../translate";
import React, { useEffect, useRef } from "react";
import { flushSync } from "react-dom";
import { Ellipsis, Play, Square, GripVertical, Clock3, Boxes } from "lucide-react";
import type { InstancesViewProps } from "./InstancesView";
import { api } from "../api";
import { useMedia, Picker } from "./Personalize";
import { intensity, menu } from "./WorkspaceUI";
import { loaderDisplayName, loaderDotColor, formatPlaytime } from "../utils/format";

export function reordered(ids: string[], from: number, to: number) {
  const next = ids.slice();
  if (from >= 0 && to >= 0 && from < ids.length && to < ids.length)
    next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

// Slot geometry remains fixed while the cards move. The target never depends
// on an animated neighbour's current position.
export function nearestSlot(slots: { x: number; y: number }[], x: number, y: number) {
  let bestY = Infinity,
    bestX = Infinity,
    index = 0;
  slots.forEach((s, i) => {
    const dy = Math.abs(s.y - y),
      dx = Math.abs(s.x - x);
    if (dy < bestY || (dy === bestY && dx < bestX)) {
      bestY = dy;
      bestX = dx;
      index = i;
    }
  });
  return index;
}

type Props = InstancesViewProps & { mode: "list" | "grid" };
export function InstanceLibrary({
  mode,
  instances,
  t,
  lang,
  preparingId,
  onReorder,
  onSelectInstance,
  onOpenEdit,
  onDelete,
  onDuplicate,
  onLaunch,
  onStop,
}: Props) {
  const tr = useText();
  const root = useRef<HTMLDivElement>(null);
  const cancel = useRef<(() => void) | null>(null);
  const blockClick = useRef(false);
  const ids = instances.map((i) => i.id);
  const signature = JSON.stringify(ids);
  useEffect(() => () => cancel.current?.(), [signature]);
  function persist(next: string[]) {
    onReorder(next);
    localStorage.setItem("instanceOrder", JSON.stringify(next));
  }
  function start(e: React.PointerEvent<HTMLButtonElement>, from: number) {
    if (!e.isPrimary || e.button !== 0 || cancel.current) return;
    blockClick.current = false;
    const board = root.current!,
      viewport = board.closest<HTMLElement>(".instance-page")!;
    const handle = e.currentTarget,
      pointer = e.pointerId;
    const cards = Array.from(board.children) as HTMLElement[];
    const held = cards[from];
    if (!held) return;
    cards.forEach((card) => card.getAnimations?.().forEach((animation) => animation.cancel()));
    const box = held.getBoundingClientRect();
    const zoom = box.width / held.offsetWidth;
    const origin = board.getBoundingClientRect();
    const slots = cards.map((card) => {
      const r = card.getBoundingClientRect();
      return { x: r.left + r.width / 2 - origin.left, y: r.top + r.height / 2 - origin.top };
    });
    const x0 = e.clientX,
      y0 = e.clientY;
    let x = x0,
      y = y0,
      to = from,
      active = false,
      frame = 0;
    function position() {
      const bounds = board.getBoundingClientRect();
      const dx = x - x0 + origin.left - bounds.left,
        dy = y - y0 + origin.top - bounds.top;
      held.style.translate = dx / zoom + "px " + dy / zoom + "px";
      const target = nearestSlot(slots, slots[from].x + dx, slots[from].y + dy);
      if (target === to) return;
      to = target;
      reordered(
        ids.map((_, i) => String(i)),
        from,
        to,
      ).forEach((value, i) => {
        const n = Number(value);
        if (n !== from)
          cards[n].style.translate =
            (slots[i].x - slots[n].x) / zoom + "px " + (slots[i].y - slots[n].y) / zoom + "px";
      });
    }
    function tick() {
      const r = viewport.getBoundingClientRect();
      const speed =
        Math.min(18, Math.max(0, 44 - r.bottom + y) * 0.45) -
        Math.min(18, Math.max(0, 44 + r.top - y) * 0.45);
      if (speed) viewport.scrollTop += speed;
      position();
      frame = requestAnimationFrame(tick);
    }
    function move(event: PointerEvent) {
      if (event.pointerId !== pointer) return;
      x = event.clientX;
      y = event.clientY;
      if (!active && Math.hypot(x - x0, y - y0) >= 6) {
        active = true;
        blockClick.current = true;
        board.dataset.dragging = "true";
        held.dataset.lifted = "true";
        tick();
      }
    }
    function up(event: PointerEvent) {
      if (event.pointerId !== pointer) return;
      if (active) {
        x = event.clientX;
        y = event.clientY;
        position();
      }
      finish(true);
    }
    function key(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        abort();
      }
    }
    function abort() {
      finish(false);
    }
    function finish(commit: boolean) {
      cancelAnimationFrame(frame);
      cancel.current = null;
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("lostpointercapture", abort);
      handle.removeEventListener("pointercancel", abort);
      window.removeEventListener("keydown", key);
      window.removeEventListener("blur", abort);
      window.removeEventListener("resize", abort);
      if (handle.hasPointerCapture(pointer)) handle.releasePointerCapture(pointer);
      if (!active) return;
      const before = cards.map((card) => card.getBoundingClientRect());
      delete held.dataset.lifted;
      delete board.dataset.dragging;
      for (const card of cards) {
        card.style.transition = "none";
        card.style.translate = "";
      }
      if (commit && from !== to) flushSync(() => persist(reordered(ids, from, to)));
      const after = cards.map((card) => card.getBoundingClientRect());
      const duration = 180 * intensity();
      cards.forEach((card, i) => {
        card.style.transition = "";
        const dx = (before[i].left - after[i].left) / zoom,
          dy = (before[i].top - after[i].top) / zoom;
        if (duration && (dx || dy))
          card.animate([{ translate: dx + "px " + dy + "px" }, { translate: "0px 0px" }], {
            duration,
            easing: "cubic-bezier(.2,.8,.2,1)",
          });
      });
    }
    cancel.current = abort;
    handle.setPointerCapture(pointer);
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("lostpointercapture", abort);
    handle.addEventListener("pointercancel", abort);
    window.addEventListener("keydown", key);
    window.addEventListener("blur", abort);
    window.addEventListener("resize", abort);
  }
  return (
    <div ref={root} className={"instance-library library-" + mode}>
      {instances.map((inst, index) => {
        const busy = preparingId === inst.id;
        const accent = inst.accentColor || loaderDotColor(inst.loader);
        function options(e: React.MouseEvent) {
          menu(e, [
            [tr("Открыть сборку"), () => onSelectInstance(inst.id)],
            [tr("Параметры"), () => onOpenEdit(inst)],
            [tr("Дублировать"), () => onDuplicate(inst)],
            [t.common.openFolder, () => api.openFolder("instance:" + inst.id)],
            [t.common.delete, () => onDelete(inst), inst.isRunning || busy],
          ]);
        }
        return (
          <article
            className="library-card"
            key={inst.id}
            data-instance={inst.id}
            style={{ "--pack-tone": accent } as React.CSSProperties}
            onContextMenu={options}
          >
            <Artwork id={inst.id} />
            <div className="library-meta">
              <div className="flex items-center gap-2 min-w-0">
                {mode === "list" && <GripVertical size={15} className="shrink-0 opacity-40" />}
                {inst.iconDataUrl && (
                  <img className="size-6 rounded-md object-cover" alt="" src={inst.iconDataUrl} />
                )}
                <strong className="truncate font-medium text-[16px]">{inst.name}</strong>
              </div>
              <div className="flex items-center gap-2 text-[12px] text-[var(--text-secondary)]">
                <i className="size-2 rounded-full bg-[var(--pack-tone)]" />
                {loaderDisplayName(inst.loader)} · {inst.mcVersion}
                {inst.isRunning && <span className="text-[var(--accent)]">{t.common.running}</span>}
              </div>
            </div>
            <div className="library-stats">
              <span title={t.instances.modsCount}>
                <Boxes size={14} />
                {inst.modCount}
              </span>
              <span title={t.instances.playtime}>
                <Clock3 size={14} />
                {inst.playTimeSecs ? formatPlaytime(inst.playTimeSecs, lang) : "—"}
              </span>
            </div>
            <button
              className="library-open"
              aria-label={tr("Открыть ") + inst.name}
              onPointerDown={(e) => start(e, index)}
              onClick={(e) => {
                if (!e.detail || !blockClick.current) onSelectInstance(inst.id);
                blockClick.current = false;
              }}
              onKeyDown={(e) => {
                if (!e.altKey || !["ArrowUp", "ArrowLeft", "ArrowRight", "ArrowDown"].includes(e.key)) return;
                e.preventDefault();
                const cards = Array.from(root.current!.children) as HTMLElement[];
                const perRow = cards.filter((card) => card.offsetTop === cards[0].offsetTop).length;
                const step = mode === "grid" && ["ArrowUp", "ArrowDown"].includes(e.key) ? perRow : 1;
                persist(
                  reordered(ids, index, index + (["ArrowUp", "ArrowLeft"].includes(e.key) ? -step : step)),
                );
              }}
            />
            <div className="library-actions">
              <button className="library-more" aria-label={tr("Действия · ") + inst.name} onClick={options}>
                <Ellipsis size={18} />
              </button>
              <button
                className="library-play"
                disabled={busy}
                title={inst.isRunning ? t.instances.stop : t.instances.play}
                aria-label={(inst.isRunning ? t.instances.stop : t.instances.play) + " · " + inst.name}
                onClick={() => {
                  if (inst.isRunning) onStop(inst.id);
                  else onLaunch(inst);
                }}
              >
                {busy ? (
                  "…"
                ) : inst.isRunning ? (
                  <Square size={14} fill="currentColor" />
                ) : (
                  <Play size={14} fill="currentColor" />
                )}
              </button>
            </div>
          </article>
        );
      })}
    </div>
  );
}

function Artwork({ id }: { id: string }) {
  const key = "cover:" + id,
    asset = useMedia(key);
  return (
    <div className="library-art">
      {asset ? <img src={asset.url} alt="" draggable={false} /> : <Landscape id={id} />}
      <Picker id={key} compact hasImage={!!asset} />
    </div>
  );
}

export const Landscape = React.memo(function Landscape({ id }: { id: string }) {
  const gradient = React.useId().replace(/:/g, "");
  let seed = Array.from(id).reduce((sum, c) => (Math.imul(sum, 31) + c.charCodeAt(0)) | 0, 71);
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const sun = 30 + Math.round(random() * 100);
  const ridge = (bottom: number, amplitude: number) => {
    const phase = random() * 7;
    let d = "M0 80";
    for (let i = 0; i < 80; i++)
      d +=
        "V" +
        Math.round(
          bottom +
            amplitude * (0.55 * Math.cos(i * 0.13 + phase) + 0.35 * Math.sin(i * 0.22) + 0.16 * random()),
        ) +
        "h2";
    return d + "V80Z";
  };
  return (
    <svg
      viewBox="0 0 160 80"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      shapeRendering="crispEdges"
    >
      <defs>
        <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
          <stop stopColor="#0d1724" />
          <stop offset=".76" stopColor="var(--pack-tone)" />
          <stop offset="1" stopColor="#ffe6bf" />
        </linearGradient>
      </defs>
      <path fill={"url(#" + gradient + ")"} d="M0 0H160V80H0Z" />
      {Array.from({ length: 29 }, (_, i) => (
        <rect
          key={i}
          x={Math.floor(random() * 160)}
          y={Math.floor(random() * 32)}
          width="0.6"
          height=".65"
          fill="white"
          opacity={random() * 0.65 + 0.15}
        />
      ))}
      <rect x={sun} y="21" width="11" height="11" fill="#ffefc9" />
      <path d={ridge(42, 14)} fill="#172532" opacity=".38" />
      <path d={ridge(51, 11)} fill="#14222d" opacity=".63" />
      <path d={ridge(63, 11)} fill="#12222a" />
      {Array.from({ length: 38 }, (_, i) => {
        const x = Math.floor(random() * 160),
          h = Math.floor(5 + random() * 11 + Math.abs(x - 80) * 0.3);
        return (
          <path
            key={i}
            transform={"translate(" + x + " 80) scale(" + h / 27 + ")"}
            fill="#0b151d"
            d="M-1 0v-4h-6v-3h2v-3h2v-2h-2v-3h2v-4h1v-3h1v-5h2v5h1v3h1v4h2v3h-2v2h2v3h2v3h-6v4Z"
          />
        );
      })}
      <path d={ridge(75, 5)} fill="#0b151d" />
    </svg>
  );
});
