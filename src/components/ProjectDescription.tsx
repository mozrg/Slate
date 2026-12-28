import { useText } from "../translate";
import { useEffect, useMemo, useState, type MouseEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { marked } from "marked";
import DOMPurify from "dompurify";
import { api } from "../api";
import { Lightbox } from "./Lightbox";
import { SlateSpinner } from "./SlateUI";
import type { ModSearchItem } from "../types";

const cache = new Map<string, string>();

async function load(item: ModSearchItem, signal: AbortSignal): Promise<string> {
  if (item.source === "curseforge") return invoke<string>("curseforge_description", { projectId: item.id });
  if (item.source === "github") {
    const res = await fetch(`https://api.github.com/repos/${item.id}/readme`,
      { signal, headers: { Accept: "application/vnd.github.html" } });
    if (!res.ok) throw new Error(String(res.status));
    return res.text();
  }
  const res = await fetch("https://api.modrinth.com/v2/project/" + encodeURIComponent(item.id), { signal });
  if (!res.ok) throw new Error(String(res.status));
  return marked.parse((await res.json()).body ?? "", { async: false, gfm: true });
}

/** Authors write this HTML, and the page can call the app, so it is always sanitized. */
const clean = (html: string) => DOMPurify.sanitize(html, {
  USE_PROFILES: { html: true },
  FORBID_TAGS: ["style", "form", "input", "button", "textarea", "select", "iframe"],
  FORBID_ATTR: ["style", "class", "id", "name"],
});

export function ProjectDescription({ item }: { item: ModSearchItem }) {
  const tr = useText();
  const key = item.source + ":" + item.id;
  const [html, setHtml] = useState<string | null>(cache.get(key) ?? null);
  const [failed, fail] = useState(false);
  const [zoom, setZoom] = useState<{ images: string[]; start: number } | null>(null);
  useEffect(() => {
    if (cache.has(key)) return setHtml(cache.get(key)!);
    const abort = new AbortController();
    setHtml(null);
    fail(false);
    load(item, abort.signal)
      .then(raw => { if (!abort.signal.aborted) { cache.set(key, raw); setHtml(raw); } })
      .catch(() => { if (!abort.signal.aborted) fail(true); });
    return () => abort.abort();
  }, [key]);
  const safe = useMemo(() => (html === null ? "" : clean(html)), [html]);
  const click = (e: MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    const link = target.closest("a");
    if (link) {
      e.preventDefault();
      const href = link.getAttribute("href") ?? "";
      if (/^https?:\/\//i.test(href)) void api.openExternal(href);
    } else if (target instanceof HTMLImageElement) {
      const all = [...e.currentTarget.querySelectorAll("img")];
      setZoom({ images: all.map(i => i.src), start: all.indexOf(target) });
    }
  };
  if (failed) return <p className="text-white/50">{tr("Не удалось загрузить полное описание.")}</p>;
  if (html === null) return <SlateSpinner size={16} />;
  return <>
    <div className="project-markdown" onClick={click} onAuxClick={e => e.preventDefault()} dangerouslySetInnerHTML={{ __html: safe }} />
    {zoom && <Lightbox {...zoom} close={() => setZoom(null)} />}
  </>;
}
