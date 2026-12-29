import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { isTauri } from "./api";
import type { CoopStatus } from "./types";

const key = "slate.skins";
function all(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(key) || "{}") ?? {};
  } catch {
    return {};
  }
}
/** Last skin seen for a player, so people who are offline keep their head. */
export const skinOf = (name: string): string | undefined => all()[name];
function remember(found: [string, string][]) {
  const skins = all();
  for (const [name, skin] of found) skins[name] = skin;
  try {
    localStorage.setItem(key, JSON.stringify(Object.fromEntries(Object.entries(skins).slice(-100))));
  } catch {
    // Without storage the letter-free default head is shown.
  }
}

/** Sends the active account's skin to the network as a small PNG. */
export function useMySkin(name?: string, source?: string | null) {
  useEffect(() => {
    let current = true;
    const send = (skin: string | null) => {
      if (!current) return;
      if (name && skin) remember([[name, skin]]);
      if (isTauri()) void invoke("coop_set_skin", { skin }).catch(() => {});
    };
    if (!source) {
      send(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      // HD skins are scaled down; old 64×32 skins keep their shape.
      const canvas = document.createElement("canvas");
      canvas.width = 64;
      canvas.height = Math.round((64 * img.height) / img.width);
      const ctx = canvas.getContext("2d");
      if (!ctx) return send(null);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      try {
        send(canvas.toDataURL("image/png"));
      } catch {
        send(null);
      }
    };
    img.onerror = () => send(null);
    img.src = source;
    return () => {
      current = false;
    };
  }, [name, source]);
}

/** Fetches skins whenever somebody new appears in the player list. */
export function useRoomSkins(st: CoopStatus) {
  const stamp = st.players?.map((p) => p.name + ":" + (p.skin ?? "")).join("|") ?? "";
  useEffect(() => {
    if (!isTauri() || !stamp) return;
    let current = true;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      const skins = await invoke<Record<string, string>>("coop_skins").catch(() => ({}) as Record<string, string>);
      if (!current) return;
      const players = (st.players ?? []).filter((p) => p.skin);
      remember(players.filter((p) => skins[p.skin!]).map((p) => [p.name, skins[p.skin!]]));
      // The images can arrive a little after the names.
      if (players.some((p) => !skins[p.skin!]) && ++tries < 10) timer = setTimeout(load, 1500);
    };
    void load();
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [stamp]);
}
