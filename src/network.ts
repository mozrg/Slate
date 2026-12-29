import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { isTauri } from "./api";

export type Network = {
  key: string;
  members: { id: string; name: string; online: boolean }[];
  messages: { id: number; name: string; mine: boolean; text: string; time: number; delivered?: boolean }[];
};

/** Keeps presence independent of the Minecraft tunnel and the visible tab. */
export function useNetwork(key: string, enabled: boolean, report: (error: string) => void, update: (key: string, data?: Network) => void) {
  useEffect(() => {
    if (!enabled || !isTauri()) return;
    let disposed = false, probing = false, reported = false;
    const call = (action: string) => invoke<Network>("room_network", { key, action });
    const poll = async (action: string) => {
      if (action === "ping" && probing) return;
      if (action === "ping") probing = true;
      try {
        // Leaving a game session closes its chat too, so it is reopened here.
        const data = await call(action).catch((e) => (action === "read" ? call("resume") : Promise.reject(e)));
        if (!disposed) update(key, data);
      } catch (e) {
        if (!disposed && action === "resume" && !reported) {
          reported = true;
          report(String(e));
        }
      } finally {
        if (action === "ping") probing = false;
      }
    };
    void poll("resume").then(() => { if (!disposed) void poll("ping"); });
    const timer = setInterval(() => void poll("read"), 1300);
    const ping = setInterval(() => void poll("ping"), 7000);
    return () => {
      disposed = true;
      clearInterval(timer);
      clearInterval(ping);
      update(key, undefined);
      void call("offline").catch(() => {});
    };
  }, [key, enabled]);
}
