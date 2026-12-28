import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { api, isTauri } from "./api";
import { currentGuest, displayName, hosted, invitations } from "./rooms";
import type { CoopStatus } from "./types";

export type Network = {
  key: string;
  members: { id: string; name: string; online: boolean }[];
  messages: { id: number; name: string; mine: boolean; text: string; time: number }[];
};

const selected = "slate.onlineNetwork";
export const selectedNetwork = () => localStorage.getItem(selected);
export function selectNetwork(key: string | null) {
  const previous = selectedNetwork();
  if (previous === key) return;
  if (key) localStorage.setItem(selected, key);
  else localStorage.removeItem(selected);
  if (previous && isTauri()) void invoke("room_network", { key:previous, action:"offline" }).catch(() => {});
  window.dispatchEvent(new Event("slate-network"));
}

export function useNetwork(status: CoopStatus, enabled: boolean, username: string, report: (error:string)=>void) {
  const [key, setKey] = useState(selectedNetwork);
  const [network, update] = useState<Network>();
  const pending = status.mode === "guest" && currentGuest(status, username)?.pending;
  const idle = status.mode === "idle";
  useEffect(() => {
    const changed = () => { update(undefined); setKey(selectedNetwork()); };
    window.addEventListener("slate-network", changed);
    return () => window.removeEventListener("slate-network", changed);
  }, []);
  useEffect(() => {
    const removed = status.deletedRoom || status.disconnectedRoom;
    if (removed) {
      if (removed === selectedNetwork()) selectNetwork(null);
      else if (isTauri()) void invoke("room_network",{key:removed,action:"offline"}).catch(()=>{});
    }
    if (!idle && status.roomKey && !pending) selectNetwork(status.roomKey);
  }, [status.roomKey, status.deletedRoom, status.disconnectedRoom, idle, pending]);

  // Keep presence independent of the Minecraft tunnel and the visible tab.
  useEffect(() => {
    if (!enabled || !key || !isTauri() || pending) return;
    let disposed = false, probing = false;
    const poll = async (action: string) => {
      if (action === "ping" && probing) return;
      if (action === "ping") probing = true;
      try {
        const data = await invoke<Network>("room_network", { key, action });
        if (!disposed) update(data);
      } catch (e) {
        if (!disposed && action === "resume") report(String(e));
      } finally { if (action === "ping") probing = false; }
    };
    void poll("resume").then(() => { if (!disposed) void poll("ping"); });
    const timer = setInterval(() => void poll("read"), 1300);
    const ping = setInterval(() => void poll("ping"), 7000);
    return () => { disposed = true; clearInterval(timer); clearInterval(ping); };
  }, [enabled, key, pending]);

  useEffect(() => {
    if (!enabled || !key || !idle || !isTauri()) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    const resume = async () => {
      const room = hosted().find(r => r.key === key);
      const invite = invitations().find(i => i.key === key);
      if (!room && !invite) { selectNetwork(null); return; }
      try {
        if (invite) await invoke("room_preview", {code:invite.code});
        const current = await api.coopGetStatus();
        if (disposed || selectedNetwork() !== key || current.mode !== "idle") return;
        // Never forward yesterday's LAN port on startup.
        if (room) await api.coopStartHost(0, room.name, displayName(username), room.places, room.approval, null, room.id);
        else if (invite) await api.coopJoinRoom(invite.code, displayName(username));
        if (selectedNetwork() !== key && (await api.coopGetStatus()).roomKey === key) await api.coopStop();
      } catch (e) {
        if (!disposed && room) report(String(e));
        if (!disposed) timer = setTimeout(resume, 15000);
      }
    };
    timer = setTimeout(resume, 900);
    return () => { disposed = true; clearTimeout(timer); };
  }, [enabled, idle, key, username]);
  return !pending && network?.key === key ? network : undefined;
}
