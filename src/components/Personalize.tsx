import { useEffect, useState } from "react";
import type { Instance } from "../types";
import { getCurrentWindow, LogicalSize } from "@tauri-apps/api/window";
import { SlateSlider } from "./SlateUI";
import { Grid2X2, Minimize2, Star } from "lucide-react";

const btn =
  "inline-flex items-center gap-2 text-[13px] px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 aria-pressed:text-[var(--accent)] cursor-pointer";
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
function useMedia(id: string) {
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
function Picker({ id, video = false }: { id: string; video?: boolean }) {
  const [error, set] = useState("");
  async function save(file: File | null) {
    try {
      if (file && file.size > (video ? 100 : 8) * 1024 * 1024) throw Error("Слишком большой файл");
      await media(id, file);
      window.dispatchEvent(new Event("media:" + id));
      set("");
    } catch (e) {
      set(String(e));
    }
  }
  return (
    <div className="flex items-center gap-2">
      <label className={btn}>
        {video ? "Фон · фото или видео" : "Обложка"}
        <input
          type="file"
          className="hidden"
          accept={"image/png,image/jpeg,image/webp" + (video ? ",video/mp4,video/webm" : "")}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void save(f);
            e.target.value = "";
          }}
        />
      </label>
      <button className={btn} onClick={() => save(null)}>
        Убрать
      </button>
      {error}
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
  const [prefs, set] = useState(read);
  function change(p: Partial<Theme>) {
    const next = { ...prefs, ...p };
    localStorage.setItem(key, JSON.stringify(next));
    set(next);
    window.dispatchEvent(new Event(key));
  }
  return (
    <details className="text-[13px]">
      <summary className="cursor-pointer">Фон, цвета и шрифт</summary>
      <div className="mt-4 grid gap-4">
        <Picker id="background" video />
        <div className="grid grid-cols-2 gap-6">
          <div>
            Затемнение · {prefs.dim}%
            <SlateSlider min={0} max={95} step={5} value={prefs.dim} onChange={(dim) => change({ dim })} />
          </div>
          <div>
            Размытие · {prefs.blur} px
            <SlateSlider min={0} max={25} step={1} value={prefs.blur} onChange={(blur) => change({ blur })} />
          </div>
        </div>
        <div className="flex flex-wrap gap-3">
          {(["page", "card", "text", "button"] as const).map((field, i) => (
            <label key={field} className="flex items-center gap-2">
              {["Фон", "Карточки", "Текст", "Кнопки"][i]}
              <input
                aria-label={field}
                className="font-mono rounded-md p-1 bg-white/5 w-24"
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
          <select
            aria-label="Шрифт"
            className="bg-[#232325] rounded-md p-2"
            value={prefs.font}
            onChange={(e) => change({ font: e.target.value })}
          >
            {["IBM Plex Sans", "Segoe UI", "Arial", "JetBrains Mono"].map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
          <div className="flex-1">
            Масштаб · {prefs.scale}%
            <SlateSlider
              min={85}
              max={120}
              step={5}
              value={prefs.scale}
              onChange={(scale) => change({ scale })}
            />
          </div>
          <button className={btn} onClick={() => change(defaults)}>
            Сбросить цвета и шрифт
          </button>
        </div>
      </div>
    </details>
  );
}
function Cover({ item, active, select }: { item: Instance; active: boolean; select: () => void }) {
  const asset = useMedia("cover:" + item.id);
  return (
    <button
      aria-pressed={active}
      onClick={select}
      className="rounded-xl bg-[#19191b] overflow-hidden border border-white/10 aria-pressed:border-[var(--accent)] text-left cursor-pointer hover:bg-white/10"
    >
      {asset ? (
        <img src={asset.url} className="h-24 w-full object-cover" alt="" />
      ) : (
        <div className="h-24 flex items-center justify-center font-mono text-white/60 bg-white/5">
          {item.mcVersion} · {item.loader}
        </div>
      )}
      <div className="truncate p-3">{item.name}</div>
    </button>
  );
}
export function Collection({
  items,
  active,
  select,
}: {
  items: Instance[];
  active: Instance;
  select: (id: string) => void;
}) {
  const [grid, toggle] = useState(() => localStorage.getItem("slate.grid") === "1");
  const [filter, choose] = useState("");
  const [groups, save] = useState<Record<string, string>>(() =>
    JSON.parse(localStorage.getItem("slate.groups") || "{}"),
  );
  const [stars, star] = useState<string[]>(() => JSON.parse(localStorage.getItem("slate.stars") || "[]"));
  const fav = stars.includes(active.id);
  const top = items.slice().sort((a, b) => b.playTimeSecs - a.playTimeSecs)[0];
  return (
    <div className="space-y-3 text-[13px]">
      <div className="flex gap-2 flex-wrap items-center">
        <button
          className={btn}
          aria-pressed={grid}
          onClick={() => {
            localStorage.setItem("slate.grid", grid ? "0" : "1");
            toggle(!grid);
          }}
        >
          <Grid2X2 size={15} />
          Сетка
        </button>
        <button
          className={btn}
          aria-pressed={fav}
          title="Избранное"
          onClick={() => {
            const s = fav ? stars.filter((v) => v !== active.id) : [...stars, active.id];
            star(s);
            localStorage.setItem("slate.stars", JSON.stringify(s));
          }}
        >
          <Star size={15} />
        </button>
        <select
          aria-label="Группа"
          className="rounded-lg p-2 bg-[#19191b]"
          value={filter}
          onChange={(e) => {
            choose(e.target.value);
            toggle(true);
          }}
        >
          <option value="">Все группы</option>
          <option value="*">Избранное</option>
          {[...new Set(Object.values(groups))].filter(Boolean).map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
        <input
          key={active.id}
          className="bg-white/5 rounded-lg px-3 h-8 w-40"
          aria-label="Группа текущей сборки"
          placeholder="Группа сборки"
          maxLength={36}
          defaultValue={groups[active.id] || ""}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
          onBlur={(e) => {
            const g = { ...groups, [active.id]: e.target.value.trim() };
            save(g);
            localStorage.setItem("slate.groups", JSON.stringify(g));
            if (filter && filter !== "*" && !Object.values(g).includes(filter)) choose("");
          }}
        />
        <Picker id={"cover:" + active.id} />
        <button className={btn + " ml-auto"} onClick={() => window.dispatchEvent(new Event("mini"))}>
          <Minimize2 size={14} />
          Мини
        </button>
      </div>
      {grid && (
        <>
          <div className="grid grid-cols-3 gap-3">
            {items
              .filter((i) => !filter || (filter === "*" ? stars.includes(i.id) : groups[i.id] === filter))
              .map((i) => (
                <Cover key={i.id} item={i} active={i.id === active.id} select={() => select(i.id)} />
              ))}
          </div>
          {top.playTimeSecs > 0 && (
            <div className="text-white/60">
              Больше всего времени в {top.name} · {Math.floor(top.playTimeSecs / 60)} мин
            </div>
          )}
        </>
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
    await win.setMinSize(new LogicalSize(430, 210));
    await win.setSize(new LogicalSize(490, 240));
  } else {
    const [w, h, max] = JSON.parse(sessionStorage.getItem("slate.restore") || "[1240,780,false]");
    await win.setSize(new LogicalSize(w, h));
    await win.setMinSize(new LogicalSize(960, 640));
    if (max) await win.maximize();
  }
}
