import { invoke } from "@tauri-apps/api/core";
import { isTauri } from "../api";
import type { InstalledMod } from "../types";
import { Package } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import { Picker, useMedia } from "./Personalize";

export function Cover({ id, children }: { id: string; children: React.ReactNode }) {
  const key = "cover:" + id,
    asset = useMedia(key),
    ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const section = ref.current?.closest("section");
    return () => {
      section?.style.removeProperty("--accent");
      section?.style.removeProperty("background-image");
    };
  }, [asset?.url]);
  return (
    <div ref={ref} className="detail-cover">
      {asset ? (
        <img
          className="h-32 w-64 rounded-xl object-cover"
          alt=""
          src={asset.url}
          onLoad={(e) => {
            const section = e.currentTarget.closest("section"),
              canvas = document.createElement("canvas");
            canvas.width = canvas.height = 16;
            const c = canvas.getContext("2d");
            if (!section || !c) return;
            c.drawImage(e.currentTarget, 0, 0, 16, 16);
            const data = c.getImageData(0, 0, 16, 16).data;
            let r = 0,
              g = 0,
              b = 0,
              sum = 0;
            for (let i = 0; i < data.length; i += 4) {
              const x = data[i],
                y = data[i + 1],
                z = data[i + 2],
                weight = (1 + Math.max(x, y, z) - Math.min(x, y, z)) * data[i + 3];
              r += weight * x;
              g += weight * y;
              b += weight * z;
              sum += weight;
            }
            if (!sum) return;
            const color = "rgb(" + [r, g, b].map((n) => Math.round(65 + (n / sum) * 0.74)).join(" ") + ")";
            section.style.setProperty("--accent", color);
            section.style.backgroundImage =
              "linear-gradient(110deg, transparent 30%, color-mix(in srgb, " + color + " 22%, transparent))";
          }}
        />
      ) : (
        <div className="detail-art">{children}</div>
      )}
      <Picker id={key} compact hasImage={!!asset} />
    </div>
  );
}

function ModIcon({ src, onError }: { src: string; onError: () => void }) {
  const [url, set] = useState("");
  useEffect(() => {
    let active = true,
      object = "";
    const controller = new AbortController();
    async function load() {
      if (!src.startsWith("https://") || !window.caches) return set(src);
      const cache = await caches.open("slate-mod-icons-v1");
      let response = await cache.match(src);
      if (!response) {
        response = await fetch(src, { signal: controller.signal, credentials: "omit" });
        if (!response.ok || !response.headers.get("content-type")?.startsWith("image/")) throw Error();
        const blob = await response.blob();
        if (blob.size > 512 * 1024) throw Error();
        response = new Response(blob);
        await cache.put(src, response.clone());
        const keys = await cache.keys();
        if (keys.length > 400) await cache.delete(keys[0]);
      }
      const blob = await response.blob();
      if (active) {
        object = URL.createObjectURL(blob);
        set(object);
      }
    }
    load().catch(() => {
      if (active) set(src);
    });
    return () => {
      active = false;
      controller.abort();
      URL.revokeObjectURL(object);
    };
  }, [src]);
  return (
    <img
      alt=""
      className="absolute inset-0 size-8 object-contain rounded-lg bg-[var(--bg-raised)]"
      onError={onError}
      src={url || undefined}
    />
  );
}

const localIcons = new WeakMap<InstalledMod, Promise<string | null>>();
function readIcon(instanceId: string, item: InstalledMod) {
  let pending = localIcons.get(item);
  if (!pending) {
    pending = invoke<string | null>("installed_icon", { instanceId, fileName: item.fileName }).catch(
      () => null,
    );
    localIcons.set(item, pending);
  }
  return pending;
}
export function InstalledIcon({ instanceId, item }: { instanceId: string; item: InstalledMod }) {
  const [failed, setFailed] = useState(false);
  const [local, setLocal] = useState<string | null>(null);
  const remote = failed ? null : item.iconUrl;
  useEffect(() => {
    if (remote || !isTauri() || item.contentKind !== "mod") return;
    let alive = true;
    const delay = setTimeout(
      () =>
        readIcon(instanceId, item).then((image) => {
          if (alive) setLocal(image);
        }),
      60,
    );
    return () => {
      alive = false;
      clearTimeout(delay);
    };
  }, [item, instanceId, remote]);
  return (
    <span
      aria-hidden
      className="relative grid size-8 shrink-0 place-items-center overflow-hidden rounded-lg bg-[var(--bg-raised)] text-[var(--text-muted)]"
    >
      {remote ? (
        <ModIcon src={remote} onError={() => setFailed(true)} />
      ) : local ? (
        <img className="size-8 object-contain" src={local} alt="" onError={() => setLocal(null)} />
      ) : (
        <Package size={16} strokeWidth={1.5} />
      )}
    </span>
  );
}
