import { useText } from "../translate";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

/** Full screen image viewer. Arrows switch, Esc or a click outside closes. */
export function Lightbox({ images, start, close, load }: {
  images: string[]; start: number; close: () => void; load?: (name: string) => Promise<string>;
}) {
  const tr = useText();
  const [index, show] = useState(start);
  const [loaded, setLoaded] = useState<{name: string; src: string}>();
  const name = images[index];
  useEffect(() => {
    if (!load) return;
    let active = true;
    load(name).catch(() => "").then(src => {
      if (active) setLoaded({ name, src });
    });
    return () => { active = false; };
  }, [name, load]);
  const src = load ? loaded?.name === name ? loaded.src : undefined : name;
  const step = (n: number) => show(i => (i + n + images.length) % images.length);
  useEffect(() => {
    // Capture phase, so Esc and "back" close the picture and not the page behind it.
    const key = (e: KeyboardEvent) => {
      if (!["Escape", "ArrowLeft", "ArrowRight"].includes(e.key)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === "Escape" || e.altKey) close();
      else step(e.key === "ArrowLeft" ? -1 : 1);
    };
    const back = (e: Event) => { e.preventDefault(); e.stopImmediatePropagation(); close(); };
    window.addEventListener("keydown", key, true);
    window.addEventListener("slate-back", back, true);
    return () => {
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("slate-back", back, true);
    };
  }, [close]);
  const side = "absolute top-1/2 -translate-y-1/2 size-11 rounded-full bg-white/10 hover:bg-white/20 text-white text-xl cursor-pointer";
  return createPortal(
    <div role="dialog" aria-label={tr("Просмотр изображения")} onClick={close}
      className="fixed inset-0 z-[100] bg-black/90 flex items-center justify-center p-14 animate-page-enter">
      {src ? <img src={src} alt={load ? name : ""} className="max-w-full max-h-full object-contain" onClick={e => e.stopPropagation()} />
        : <span role="status">{src === undefined ? "…" : tr("Снимок недоступен")}</span>}
      <button aria-label={tr("Закрыть")} className="absolute top-4 right-4 size-10 rounded-full bg-white/10 text-white cursor-pointer" onClick={close}>✕</button>
      {images.length > 1 && <>
        <button aria-label={tr("Предыдущее")} className={side + " left-3"} onClick={e => { e.stopPropagation(); step(-1); }}>‹</button>
        <button aria-label={tr("Следующее")} className={side + " right-3"} onClick={e => { e.stopPropagation(); step(1); }}>›</button>
        <span className="absolute bottom-4 text-white/70 text-[13px]">{index + 1} / {images.length}</span>
      </>}
    </div>, document.body);
}
