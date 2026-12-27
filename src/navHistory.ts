import { useCallback, useEffect, useState } from "react";

export interface Place { page: string; detail: string | null }
export interface History { list: Place[]; at: number }

export function visit(h: History, place: Place): History {
  const now = h.list[h.at];
  if (now && now.page === place.page && now.detail === place.detail) return h;
  const list = [...h.list.slice(0, h.at + 1), place].slice(-50);
  return { list, at: list.length - 1 };
}

/** Back / forward through pages: title bar buttons, mouse side buttons and Alt+arrows. */
export function useNavHistory(place: Place, show: (place: Place) => void, blocked: boolean) {
  const [history, setHistory] = useState<History>({ list: [place], at: 0 });
  useEffect(() => setHistory(h => visit(h, place)), [place.page, place.detail]);

  const go = useCallback((step: -1 | 1) => {
    if (blocked) return;
    // A view with its own inner page (a catalog project) may consume "back".
    if (step < 0 && !window.dispatchEvent(new Event("slate-back", { cancelable: true }))) return;
    const next = history.list[history.at + step];
    if (!next) return;
    setHistory({ ...history, at: history.at + step });
    show(next);
  }, [history, show, blocked]);

  useEffect(() => {
    const mouse = (e: MouseEvent) => {
      if (e.button !== 3 && e.button !== 4) return;
      e.preventDefault();
      if (e.type === "mouseup") go(e.button === 3 ? -1 : 1);
    };
    const key = (e: KeyboardEvent) => {
      if (!e.altKey || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
      e.preventDefault();
      go(e.key === "ArrowLeft" ? -1 : 1);
    };
    window.addEventListener("mousedown", mouse);
    window.addEventListener("mouseup", mouse);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("mousedown", mouse);
      window.removeEventListener("mouseup", mouse);
      window.removeEventListener("keydown", key);
    };
  }, [go]);

  return { go, canBack: history.at > 0, canForward: history.at < history.list.length - 1 };
}
