import { useText } from "../translate";
import {ImagePlus,X as RemoveImage} from "lucide-react"
import { useEffect, useState } from "react";
import { SlateMark } from "./SlateVisuals";
import type { Instance } from "../types";
import { getCurrentWindow, LogicalSize } from "@tauri-apps/api/window";
import { SlateSelect, SlateSlider } from "./SlateUI";
import { Maximize2, Play, Square, LoaderCircle, Minus, X } from "lucide-react";

const btn = "ui-btn";
const defaults = {
  dim: 55,
  blur: 2,
  font: "IBM Plex Sans",
  scale: 100,
  page: "",
  card: "",
  text: "",
  button: "",
};
type Theme = typeof defaults;
const key = "slate.theme.extra";
function read() {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(key) || "{}") } as Theme;
  } catch {
    return defaults;
  }
}
async function media(id: string, value?: File | null): Promise<File | undefined> {
  const db = await new Promise<IDBDatabase>((ok, fail) => {
    const req = indexedDB.open("slate-media", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("media");
    req.onsuccess = () => ok(req.result);
    req.onerror = () => fail(req.error);
  });
  try {
    return await new Promise<File | undefined>((ok, fail) => {
      const tx = db.transaction("media", value === undefined ? "readonly" : "readwrite");
      const store = tx.objectStore("media");
      const op = value === undefined ? store.get(id) : value ? store.put(value, id) : store.delete(id);
      tx.oncomplete = () => ok(value === undefined ? op.result : value || undefined);
      tx.onabort = () => fail(tx.error);
    });
  } finally {
    db.close();
  }
}
export function useMedia(id: string) {
  const [asset, set] = useState<{ url: string; video: boolean }>();
  useEffect(() => {
    let active = true,
      url = "";
    function load() {
      media(id)
        .then((f) => {
          if (!active) return;
          if (url) URL.revokeObjectURL(url);
          if (!f) {
            set(undefined);
            return;
          }
          url = URL.createObjectURL(f);
          set({ url, video: f.type.startsWith("video/") });
        })
        .catch(() => {});
    }
    load();
    window.addEventListener("media:" + id, load);
    return () => {
      active = false;
      URL.revokeObjectURL(url);
      window.removeEventListener("media:" + id, load);
    };
  }, [id]);
  return asset;
}
export function Picker({ id, video = false, compact=false,hasImage=true }: { id: string; video?: boolean;compact?:boolean;hasImage?:boolean }) {
  const tr = useText();
  const [error, set] = useState("");
  async function save(file: File | null) {
    try {
      if (file && file.size > (video ? 100 : 8) * 1024 * 1024) throw Error(tr("Слишком большой файл"));
      await media(id, file);
      window.dispatchEvent(new Event("media:" + id));
      set("");
    } catch (e) {
      set(String(e));
    }
  }
  return (
    <div className={compact?"library-picker":"flex items-center gap-2"}>
      <label className={compact?"library-edit":btn} title={compact?tr("Изменить обложку"):undefined}>
        {compact?<ImagePlus size={15}/>:video?tr("Фон · фото или видео"):tr("Обложка")}
        <input
          type="file"
          aria-label={video?tr("Фон"):tr("Изменить обложку")} className="sr-only"
          accept={"image/png,image/jpeg,image/webp" + (video ? ",video/mp4,video/webm" : "")}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void save(f);
            e.target.value = "";
          }}
        />
      </label>
      {hasImage&&<button className={compact?"library-edit":btn} aria-label={tr("Убрать обложку")} title={compact?tr("Убрать обложку"):undefined} onClick={() => save(null)}>
        {compact?<RemoveImage size={14}/>:tr("Убрать")}
      </button>}
      {error&&<span role="alert">{error}</span>}
    </div>
  );
}
export function Wallpaper() {
  const asset = useMedia("background");
  const [prefs, set] = useState(read);
  useEffect(() => {
    const load = () => set(read());
    window.addEventListener(key, load);
    return () => window.removeEventListener(key, load);
  }, []);
  useEffect(() => {
    const root = document.documentElement;
    for (const [part, val] of Object.entries(prefs)) root.style.setProperty("--custom-" + part, String(val));
    root.dataset.wallpaper = asset ? "on" : "off";
    root.style.setProperty("--custom-zoom", String(prefs.scale / 100));
    const video = document.querySelector<HTMLVideoElement>("#slate-film");
    if (!video) return;
    const update = () => {
      if (root.dataset.motion === "off" || matchMedia("(prefers-reduced-motion: reduce)").matches)
        video.pause();
      else void video.play().catch(() => {});
    };
    const observer = new MutationObserver(update);
    observer.observe(root, { attributes: true, attributeFilter: ["data-motion"] });
    update();
    return () => observer.disconnect();
  }, [prefs, asset]);
  if (!asset) return null;
  const common = {
    className: "absolute inset-0 w-full h-full object-cover",
    style: { filter: "blur(" + prefs.blur + "px)", opacity: 1 - prefs.dim / 100 },
    src: asset.url,
  };
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      {asset.video ? (
        <video id="slate-film" {...common} loop muted playsInline />
      ) : (
        <img {...common} alt="" />
      )}
    </div>
  );
}
export function ThemeOptions() {
  const tr = useText();
  const [prefs, set] = useState(read);
  function change(p: Partial<Theme>) {
    const next = { ...prefs, ...p };
    localStorage.setItem(key, JSON.stringify(next));
    set(next);
    window.dispatchEvent(new Event(key));
  }
  return (
    <details className="text-[13px]">
      <summary className="cursor-pointer">{tr("Фон, цвета и шрифт")}</summary>
      <div className="mt-4 grid gap-4">
        <Picker id="background" video />
        <div className="grid grid-cols-2 gap-6">
          <div>
            {tr("Затемнение ·")} {prefs.dim}%
            <SlateSlider min={0} max={95} step={5} value={prefs.dim} onChange={(dim) => change({ dim })} />
          </div>
          <div>
            {tr("Размытие ·")} {prefs.blur} px
            <SlateSlider min={0} max={25} step={1} value={prefs.blur} onChange={(blur) => change({ blur })} />
          </div>
        </div>
        <div className="flex flex-wrap gap-3">
          {(["page", "card", "text", "button"] as const).map((field, i) => (
            <label key={field} className="flex items-center gap-2">
              {[tr("Фон"), tr("Карточки"), tr("Текст"), tr("Кнопки")][i]}
              <input
                aria-label={field}
                className="ui-input !w-24 font-mono"
                placeholder="#rrggbb"
                maxLength={7}
                key={field + prefs[field]}
                defaultValue={prefs[field]}
                onBlur={(e) => {
                  if (/^#[a-f0-9]{6}$/i.test(e.target.value) || !e.target.value)
                    change({ [field]: e.target.value });
                  else e.target.value = prefs[field];
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                }}
              />
            </label>
          ))}
        </div>
        <div className="flex gap-4 items-center">
          <SlateSelect
            value={prefs.font}
            options={["IBM Plex Sans", "Segoe UI", "Arial", "JetBrains Mono"].map((value) => ({
              value,
              label: value,
            }))}
            onChange={(font) => change({ font })}
            className="w-44"
          />
          <div className="flex-1">
            {tr("Масштаб ·")} {prefs.scale}%
            <SlateSlider
              min={85}
              max={120}
              step={5}
              value={prefs.scale}
              onChange={(scale) => change({ scale })}
            />
          </div>
          <button className={btn} onClick={() => change(defaults)}>
            {tr("Сбросить цвета и шрифт")}
          </button>
        </div>
      </div>
    </details>
  );
}
export function MiniPlayer({
  items,
  active,
  select,
  restore,
  start,
  stop,
  preparing,
}: {
  items: Instance[];
  active: Instance | null;
  select: (id: string) => void;
  restore: () => void;
  start: (i: Instance) => void;
  stop: (id: string) => void;
  preparing: string | null;
}) {
  const tr = useText();
  const win = getCurrentWindow();
  return (
    <div className="flex flex-col h-full bg-[#141415] animate-page-enter">
      <div
        data-tauri-drag-region
        className="flex gap-2 items-center px-4 h-10 border-b border-white/10 bg-[#0f0f10]"
      >
        <strong className="pointer-events-none">Slate</strong>
        <span className="mr-auto text-xs text-[#85858b] pointer-events-none">{tr("Мини")}</span>
        <button className="mini-control" title={tr("Развернуть Slate")} onClick={restore}>
          <Maximize2 size={14} />
        </button>
        <button className="mini-control" title={tr("Свернуть")} onClick={() => win.minimize()}>
          <Minus size={15} />
        </button>
        <button className="mini-control hover:bg-red-500/30" title={tr("Закрыть")} onClick={() => win.close()}>
          <X size={15} />
        </button>
      </div>
      {active ? (
        <div className="flex flex-col justify-center flex-1 p-4 gap-3">
          <div className="flex items-center gap-3">
            {active.iconDataUrl ? (
              <img src={active.iconDataUrl} className="size-10 rounded-xl" alt="" />
            ) : (
              <div className="size-10 grid place-items-center rounded-xl bg-white/5">
                <SlateMark size={30} />
              </div>
            )}
            <SlateSelect
              className="flex-1 min-w-0"
              value={active.id}
              options={items.map((i) => ({
                value: i.id,
                label: i.name,
                meta: i.mcVersion,
                dotColor: i.accentColor || "#4cc38a",
              }))}
              onChange={select}
            />
          </div>
          <div className="flex items-center gap-2 text-[12px] text-[#a1a1a6]">
            <span className="capitalize">{active.loader}</span> · {active.mcVersion} · {active.memoryMb} {tr("МБ")}
            <span className="ml-auto flex gap-2 items-center">
              <span
                className="size-1.5 rounded-full"
                style={{ background: preparing ? "#f7de77" : "var(--accent)" }}
              />
              {active.isRunning ? tr("В игре") : preparing ? tr("Подготовка") : tr("Готово")}
            </span>
          </div>
          <button
            className="h-10 rounded-lg font-medium bg-[#ededed] text-[#141415] cursor-pointer hover:brightness-90 flex items-center justify-center gap-2 disabled:opacity-60"
            disabled={!!preparing && !active.isRunning}
            onClick={() => (active.isRunning ? stop(active.id) : start(active))}
          >
            {active.isRunning ? (
              <Square size={14} />
            ) : preparing ? (
              <LoaderCircle className="animate-spin" size={16} />
            ) : (
              <Play size={15} fill="currentColor" />
            )}
            {active.isRunning ? tr("Остановить") : preparing ? tr("Запускаем…") : tr("Играть")}
          </button>
        </div>
      ) : (
        <button className="m-auto" onClick={restore}>
          {tr("Открыть сборки")}
        </button>
      )}
    </div>
  );
}
export async function compact(small: boolean) {
  const win = getCurrentWindow();
  if (small) {
    const size = await win.innerSize();
    const scale = await win.scaleFactor();
    sessionStorage.setItem(
      "slate.restore",
      JSON.stringify([size.width / scale, size.height / scale, await win.isMaximized()]),
    );
    await win.unmaximize();
    await win.setMinSize(new LogicalSize(400, 208));
    await win.setSize(new LogicalSize(440, 220));
  } else {
    const [w, h, max] = JSON.parse(sessionStorage.getItem("slate.restore") || "[1240,780,false]");
    await win.setSize(new LogicalSize(w, h));
    await win.setMinSize(new LogicalSize(960, 640));
    if (max) await win.maximize();
  }
}
