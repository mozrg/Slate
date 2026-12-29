import { type Translate } from "./translate";
import { useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { isTauri } from "./api";
import type { CoopStatus, CoopPlayer } from "./types";

export type HostedRoom = {
  name: string;
  id: string;
  key?: string;
  places: number;
  approval: boolean;
  /** Entered by hand. Empty means the port is taken from the running instance. */
  manualPort?: number;
  instanceId?: string;
};
export type Invitation = { name: string; code: string; key?: string };
export function readList<T>(key: string): T[] {
  try {
    const data = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}
export const hosted = () => readList<HostedRoom>("slate.rooms");
/** Last LAN port seen in each running instance. */
export type LanPorts = Record<string, number>;
export const roomPort = (room: HostedRoom, lanPorts: LanPorts) =>
  room.manualPort ?? (room.instanceId ? lanPorts[room.instanceId] : undefined) ?? 0;

/** Keeps the open network pointed at the world of its own instance. */
export function useRoomPort(st: CoopStatus, lanPorts: LanPorts, report: (error: string) => void) {
  useEffect(() => {
    if (!isTauri() || st.mode !== "host" || !st.roomKey) return;
    const room = hosted().find((r) => r.key === st.roomKey);
    if (!room) return;
    const port = roomPort(room, lanPorts);
    if (port !== (st.targetPort ?? 0))
      void invoke("coop_port", { key: st.roomKey, port }).catch((e) => report(String(e)));
  }, [st, lanPorts]);
}

export function nextRoomName(rooms: HostedRoom[], base = "Slate World") {
  const names = new Set(rooms.map((r) => r.name.trim().toLowerCase()));
  const root = base.trim().slice(0, 48) || "Slate World";
  let name = root;
  for (let n = 2; names.has(name.toLowerCase()); n++) {
    const suffix = " " + n;
    name = root.slice(0, 48 - suffix.length) + suffix;
  }
  return name;
}

export function saveHostedRoom(room: HostedRoom) {
  const next = [room, ...hosted().filter((r) => r.id !== room.id)];
  localStorage.setItem("slate.rooms", JSON.stringify(next));
  return next;
}
export const invitations = () => readList<Invitation>("roomInvites");
export const displayName = (fallback: string) => localStorage.getItem("roomDisplayName")?.trim() || fallback;

export function rememberGuest(st: CoopStatus) {
  if (st.mode !== "guest" || !st.inviteCode) return;
  const room = { name: st.roomName, code: st.inviteCode, key: st.roomKey ?? undefined };
  const rooms = invitations().filter((i) => i.code !== room.code && (!room.key || room.key !== i.key));
  localStorage.setItem("roomInvites", JSON.stringify([room, ...rooms]));
}
export function clearRoom(key: string) {
  localStorage.setItem("roomInvites", JSON.stringify(invitations().filter((i) => i.key !== key)));
  localStorage.removeItem("connections:" + key);
}
export function currentGuest(st: CoopStatus, name: string) {
  return st.players?.find((p) => !p.host && (st.selfId != null ? p.id === st.selfId : p.name === name));
}

export function connections(key?: string) {
  return key ? readList<CoopPlayer>("connections:" + key) : [];
}
export function mergeConnections(history: CoopPlayer[], players: CoopPlayer[]) {
  const fresh = new Set(players.map((p) => p.joinedAt + ":" + p.id));
  return [...players, ...history.filter((p) => !fresh.has(p.joinedAt + ":" + p.id))];
}

// Keep recording while the user is in the library or in Minecraft.
export function useRoomSession(st: CoopStatus, report: (error: string) => void, tr: Translate) {
  const saved = useRef("");
  const { roomKey, mode, inviteCode, roomName, deletedRoom, localPort } = st;
  useEffect(() => {
    if (deletedRoom) clearRoom(deletedRoom);
    if (mode === "guest" && roomKey && localPort) {
      rememberGuest(st);
      localStorage.setItem("proxy:" + localPort, roomKey);
    }
  }, [roomKey, mode, inviteCode, roomName, deletedRoom, localPort]);
  useEffect(() => {
    if (!roomKey || !st.players?.length) {
      saved.current = "";
      return;
    }
    // Save first measurements and changes of network route, not every RTT tick.
    const stamp =
      roomKey + JSON.stringify(st.players.map((p) => [p.id, p.joinedAt, p.name, p.pending, p.direct]));
    if (saved.current === stamp) return;
    saved.current = stamp;
    const history = mergeConnections(connections(roomKey), st.players);
    try {
      localStorage.setItem("connections:" + roomKey, JSON.stringify(history));
    } catch {
      report(tr("Не удалось сохранить историю комнаты"));
    }
  }, [st]);

  useEffect(() => {
    if (!isTauri() || mode !== "host" || !roomKey) return;
    let cancelled = false;
    let previous: string | undefined;
    let error = "";
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      const instanceId = hosted().find((r) => r.key === roomKey)?.instanceId;
      try {
        if (instanceId) {
          previous = await invoke<string>("refresh_room_pack", {
            key: roomKey,
            instanceId,
            previous,
            required: readList<string>("required:" + instanceId),
          });
          error = "";
        }
      } catch (e) {
        if (!cancelled && String(e) !== error && !String(e).includes("занята")) {
          error = String(e);
          report(tr("Не удалось обновить список модов комнаты. ") + error);
        }
      }
      if (!cancelled) timer = setTimeout(refresh, 5000);
    }
    timer = setTimeout(refresh, 1500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [mode, roomKey, tr]);
}

export function proxyRoom(server?: string | null) {
  if (!server?.startsWith("127.0.0.1:")) return null;
  return localStorage.getItem("proxy:" + server.split(":")[1]);
}
