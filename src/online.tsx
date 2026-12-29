import { useEffect, useRef, useState } from "react";
import { api, isTauri } from "./api";
import { hosted, invitations, saveHostedRoom, useRoomPort, useRoomSession, type LanPorts } from "./rooms";
import { useRoomSkins } from "./coopSkins";
import { useNetwork, type Network } from "./network";
import type { Translate } from "./translate";
import type { CoopStatus } from "./types";

export type Statuses = Record<string, CoopStatus>;

/** Networks the host removed us from. They stay closed until the switch is toggled again. */
export const blocked = new Set<string>();

const flag = "slate.online";
// People who were in a network before the switch existed stay online after the update.
const wasOnline = () => {
  const saved = localStorage.getItem(flag);
  return saved ? saved === "1" : !!localStorage.getItem("slate.onlineNetwork");
};

/** One switch for the whole profile: while on, every saved network is connected. */
export function useOnline(ready: boolean, username: string, apply: (st: CoopStatus) => void, report: (error: string) => void) {
  const [online, set] = useState(wasOnline);
  const wanted = useRef(online);
  const setOnline = (value: boolean) => {
    wanted.current = value;
    localStorage.setItem(flag, value ? "1" : "0");
    if (value) blocked.clear();
    set(value);
  };

  useEffect(() => {
    if (!ready || !isTauri()) return;
    if (!online) {
      void api.coopStop().catch((e) => report(String(e)));
      return;
    }
    const busy = new Set<string>();
    const failed = new Map<string, number>();
    let disposed = false;

    const connect = async (id: string, start: () => Promise<CoopStatus>, mine: boolean) => {
      busy.add(id);
      try {
        const st = await start();
        // The switch may have been turned off while we were connecting.
        if (!wanted.current) await api.coopStop(st.roomKey ?? undefined);
        else apply(st);
        failed.delete(id);
      } catch (e) {
        // A friend being offline is normal; a network of our own failing is not.
        if (mine && !failed.has(id) && !/уже|removed/.test(String(e))) report(String(e));
        failed.set(id, Date.now() + 15000);
      } finally {
        busy.delete(id);
      }
    };

    const tick = async () => {
      const open = new Set((await api.coopGetStatuses()).map((s) => s.roomKey));
      if (disposed) return;
      const free = (id: string) => !busy.has(id) && (failed.get(id) ?? 0) <= Date.now();
      for (const room of hosted()) {
        const id = room.key ?? room.id;
        if ((room.key && open.has(room.key)) || !free(id)) continue;
        void connect(id, async () => {
          const st = await api.coopStartHost(room.manualPort ?? 0, room.name, username, room.places, room.approval, null, room.id);
          const latest = hosted().find((r) => r.id === room.id);
          // Deleted while it was opening: close it again.
          if (!latest) {
            await api.coopStop(st.roomKey ?? undefined);
            throw Error("removed");
          }
          if (!latest.key && st.roomKey) saveHostedRoom({ ...latest, key: st.roomKey });
          return st;
        }, true);
      }
      for (const invite of invitations()) {
        const id = invite.key;
        if (!id || open.has(id) || blocked.has(id) || !free(id)) continue;
        void connect(id, async () => {
          const st = await api.coopJoinRoom(invite.code, username);
          // Left while we were joining.
          if (!invitations().some((i) => i.key === id)) {
            await api.coopStop(id);
            throw Error("removed");
          }
          return st;
        }, false);
      }
    };

    // The first connection waits a moment so that the skin is ready to be sent.
    const first = setTimeout(() => void tick(), 900);
    const timer = setInterval(() => void tick(), 4000);
    return () => {
      disposed = true;
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [ready, online, username]);

  return [online, setOnline] as const;
}

/** Background work of one connected network. */
export function RoomEffects({ status, lanPorts, report, tr }: {
  status: CoopStatus; lanPorts: LanPorts; report: (error: string) => void; tr: Translate;
}) {
  useRoomPort(status, lanPorts, report);
  useRoomSkins(status);
  useRoomSession(status, report, tr);
  return null;
}

/** Chat and presence of one network; they work even while its host is away. */
export function NetworkPresence({ roomKey, pending, report, update }: {
  roomKey: string; pending: boolean; report: (error: string) => void; update: (key: string, data?: Network) => void;
}) {
  useNetwork(roomKey, !pending, report, update);
  return null;
}
