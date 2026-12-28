import { useText } from "../translate";
import { useEffect, useState, useLayoutEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

/** The only modal window style in the launcher. */
export function SlateDialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const tr = useText();
  const layer = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = layer.current;
    return () => {
      if (!node || document.documentElement.dataset.motion === "off" || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const copy = node.cloneNode(true) as HTMLDivElement;
      copy.inert = true;
      copy.setAttribute("aria-hidden", "true");
      copy.style.pointerEvents = "none";
      copy.style.animation = "none";
      queueMicrotask(() => {
        if (node.isConnected) return;
        const panel = copy.firstElementChild as HTMLElement;
        panel.style.animation = "none";
        document.body.append(copy);
        panel.animate([{transform:"none"},{transform:"translateY(5px) scale(.98)"}], {duration:140,easing:"ease-in"});
        const fade = copy.animate([{opacity:1},{opacity:0}], {duration:140});
        fade.onfinish = fade.oncancel = () => copy.remove();
      });
    };
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      close();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [close]);
  return createPortal(
    <div ref={layer} className="fixed inset-0 z-[90] bg-black/65 flex items-center justify-center p-6 animate-page-enter" onClick={close}>
      <div role="dialog" aria-modal="true" aria-label={title} onClick={e => e.stopPropagation()}
        className="ui-card w-full max-w-lg max-h-[80vh] overflow-auto space-y-3 text-[13px] text-[#ededed] shadow-2xl">
        <div className="flex items-center gap-3">
          <strong className="mr-auto text-[15px] font-medium">{title}</strong>
          <button className="size-8 grid place-items-center rounded-lg text-[#85858b] hover:bg-white/10 cursor-pointer" aria-label={tr("Закрыть")} onClick={close}><X size={16} /></button>
        </div>
        {children}
      </div>
    </div>, document.body);
}

interface Question { text: string; ok: string; danger: boolean; answer: (yes: boolean) => void }
let show: ((q: Question) => void) | null = null;

/** Replaces the browser's confirm() window. */
export const askConfirm = (text: string, ok = "", danger = false) =>
  new Promise<boolean>(answer => (show ? show({ text, ok, danger, answer }) : answer(false)));

export function ConfirmHost() {
  const tr = useText();
  const [queue, setQueue] = useState<Question[]>([]);
  useEffect(() => {
    show = q => setQueue(list => [...list, q]);
    return () => { show = null; };
  }, []);
  const q = queue[0];
  if (!q) return null;
  const done = (yes: boolean) => { q.answer(yes); setQueue(list => list.slice(1)); };
  return <SlateDialog title={tr("Подтвердите действие")} close={() => done(false)}>
    <p className="whitespace-pre-line text-white/70 break-words">{q.text}</p>
    <div className="flex justify-end gap-2">
      <button className="ui-btn" onClick={() => done(false)}>{tr("Отмена")}</button>
      <button autoFocus className={q.danger ? "ui-btn ui-btn-danger" : "ui-btn-primary"} onClick={() => done(true)}>{q.ok || tr("Продолжить")}</button>
    </div>
  </SlateDialog>;
}
