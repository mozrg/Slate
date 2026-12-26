import React, { useState } from "react";
import {
  Check,
  Copy,
  Radio,
  Square,
  Users,
  Wifi,
} from "lucide-react";
import { api } from "../api";
import type { CoopStatus, Instance } from "../types";
import type { LocaleStrings } from "../i18n";
import { SlateNumberStepper, SlateSpinner } from "./SlateUI";
import { formatBytes } from "../utils/format";

interface CoopViewProps {
  t: LocaleStrings;
  status: CoopStatus;
  detectedLanPort: number | null;
  activeInstance: Instance | null;
  onStatusChanged: (st: CoopStatus) => void;
}

export const CoopView: React.FC<CoopViewProps> = ({
  t,
  status,
  detectedLanPort,
  activeInstance,
  onStatusChanged,
}) => {
  const [hostPort, setHostPort] = useState<number>(detectedLanPort ?? 25565);
  const [roomName, setRoomName] = useState(
    activeInstance ? activeInstance.name : "Slate World"
  );
  const [joinCode, setJoinCode] = useState("");
  const [busy, setBusy] = useState<"host" | "join" | "stop" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const copyText = (key: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleStartHost = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy("host");
    setError(null);
    try {
      const next = await api.coopStartHost(hostPort, roomName);
      onStatusChanged(next);
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(null);
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    setBusy("join");
    setError(null);
    try {
      const next = await api.coopJoinRoom(joinCode.trim());
      onStatusChanged(next);
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(null);
    }
  };

  const handleStop = async () => {
    setBusy("stop");
    setError(null);
    try {
      const next = await api.coopStop();
      onStatusChanged(next);
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(null);
    }
  };

  const isActive = status.mode === "host" || status.mode === "guest";

  return (
    <div className="h-full overflow-y-auto px-8 py-6 animate-page-enter">
      <div className="max-w-[1040px] mx-auto flex flex-col gap-6 pb-8">
        <div>
          <h1 className="text-[28px] leading-[1.15] font-medium text-[#ededed] tracking-[-0.015em]">
            {t.coop.title}
          </h1>
          <p className="text-[13px] text-[#a1a1a6] mt-1">{t.coop.subtitle}</p>
        </div>

        {/* Auto-detected LAN port banner */}
        {detectedLanPort !== null && status.mode === "idle" && (
          <div className="rounded-[12px] bg-[#19191b] border border-[#4cc38a]/30 px-4 py-3 flex items-center justify-between gap-4 animate-slate-enter">
            <div className="flex items-center gap-2.5 text-[13px]">
              <span className="w-2 h-2 rounded-full bg-[#4cc38a]" />
              <span className="text-[#ededed]">{t.coop.detectedLan}</span>
              <span className="font-mono-num text-[#4cc38a] font-medium">
                {detectedLanPort}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setHostPort(detectedLanPort)}
              className="h-8 px-3 rounded-[6px] bg-[#232325] hover:bg-[#2a2a2d] text-[12px] text-[#ededed] t-fast cursor-pointer"
            >
              {t.coop.usePort}
            </button>
          </div>
        )}

        {/* Active P2P Session Card */}
        {isActive && (
          <section className="rounded-[16px] bg-[#19191b] border border-[rgba(237,237,237,0.12)] p-6 flex flex-col gap-5 animate-slate-enter">
            <div className="flex items-start justify-between gap-4 flex-wrap">
              <div className="flex flex-col gap-1">
                <div className="flex items-center gap-2 font-mono-num text-[12px] text-[#4cc38a]">
                  <span className="w-2 h-2 rounded-full bg-[#4cc38a]" />
                  <span>
                    {status.mode === "host"
                      ? t.coop.activeHost
                      : t.coop.activeGuest}
                  </span>
                  {status.targetPort && (
                    <span className="text-[#85858b]">
                      · 127.0.0.1:{status.targetPort}
                    </span>
                  )}
                </div>
                <h2 className="text-[22px] font-medium text-[#ededed]">
                  {status.roomName}
                </h2>
              </div>

              <button
                type="button"
                disabled={busy === "stop"}
                onClick={handleStop}
                className="h-9 px-4 rounded-[8px] bg-[#e5484d] hover:bg-[#ed555a] text-white text-[13px] font-medium flex items-center gap-2 t-fast active:scale-[0.97] cursor-pointer"
              >
                <Square size={13} strokeWidth={1.75} />
                <span>{t.coop.stopSession}</span>
              </button>
            </div>

            {/* Live P2P telemetry */}
            <div className="grid grid-cols-3 gap-4 max-w-[480px]">
              <div className="flex flex-col gap-0.5">
                <span className="text-[12px] text-[#85858b]">
                  {t.coop.peersLabel}
                </span>
                <span className="text-[18px] font-mono-num font-medium text-[#ededed]">
                  {status.connectedPeers}
                </span>
              </div>
              <div className="flex flex-col gap-0.5">
                <span className="text-[12px] text-[#85858b]">
                  {t.coop.streamsLabel}
                </span>
                <span className="text-[18px] font-mono-num font-medium text-[#ededed]">
                  {status.activeStreams}
                </span>
              </div>
              <div className="flex flex-col gap-0.5">
                <span className="text-[12px] text-[#85858b]">
                  {t.coop.trafficLabel}
                </span>
                <span className="text-[18px] font-mono-num font-medium text-[#ededed]">
                  {formatBytes(status.bytesSent + status.bytesReceived)}
                </span>
              </div>
            </div>

            {/* Host invite code box */}
            {status.mode === "host" && status.inviteCode && (
              <div className="p-4 rounded-[10px] bg-[#141415] border border-[rgba(237,237,237,0.08)] flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] text-[#a1a1a6]">
                    {t.coop.inviteCodeLabel}
                  </span>
                  <button
                    type="button"
                    onClick={() => copyText("invite", status.inviteCode!)}
                    className="h-7 px-2.5 rounded-[6px] bg-[#232325] hover:bg-[#2a2a2d] text-[12px] text-[#ededed] flex items-center gap-1.5 t-fast cursor-pointer"
                  >
                    {copiedKey === "invite" ? (
                      <Check size={13} strokeWidth={1.5} className="text-[#4cc38a]" />
                    ) : (
                      <Copy size={13} strokeWidth={1.5} />
                    )}
                    <span>
                      {copiedKey === "invite" ? t.common.copied : t.common.copy}
                    </span>
                  </button>
                </div>
                <div className="font-mono-num text-[12px] text-[#ededed] break-all select-all bg-[#0f0f10] p-2.5 rounded-[6px] border border-[rgba(237,237,237,0.06)]">
                  {status.inviteCode}
                </div>
              </div>
            )}

            {/* Guest local proxy + LAN broadcast indicator */}
            {status.mode === "guest" && status.localPort && (
              <div className="p-4 rounded-[10px] bg-[#141415] border border-[rgba(237,237,237,0.08)] flex flex-col gap-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-[12px] text-[#85858b]">
                      {t.coop.directAddress}
                    </div>
                    <div className="font-mono-num text-[18px] font-medium text-[#ededed] mt-0.5">
                      127.0.0.1:{status.localPort}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      copyText("addr", `127.0.0.1:${status.localPort}`)
                    }
                    className="h-8 px-3 rounded-[8px] bg-[#ededed] hover:bg-white text-[#141415] text-[12px] font-medium flex items-center gap-1.5 t-fast cursor-pointer"
                  >
                    {copiedKey === "addr" ? (
                      <Check size={13} strokeWidth={1.75} />
                    ) : (
                      <Copy size={13} strokeWidth={1.75} />
                    )}
                    <span>
                      {copiedKey === "addr" ? t.common.copied : t.common.copy}
                    </span>
                  </button>
                </div>
                {status.lanBroadcasting && (
                  <div className="flex items-center gap-2 text-[12px] text-[#4cc38a]">
                    <Wifi size={14} strokeWidth={1.5} />
                    <span>{t.coop.lanBroadcastActive}</span>
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        {error && (
          <div className="p-3.5 rounded-[10px] bg-[#e5484d]/10 border border-[#e5484d]/25 text-[13px] text-[#e5484d]">
            {error}
          </div>
        )}

        {/* Host & Join Panels */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Host card */}
          <form
            onSubmit={handleStartHost}
            className="rounded-[14px] bg-[#19191b] border border-[rgba(237,237,237,0.08)] p-5 flex flex-col gap-4"
          >
            <div className="flex items-center gap-2.5">
              <Radio size={17} strokeWidth={1.5} className="text-[#4cc38a]" />
              <h2 className="text-[16px] font-medium text-[#ededed]">
                {t.coop.hostTitle}
              </h2>
            </div>
            <p className="text-[13px] text-[#a1a1a6] leading-5">
              {t.coop.hostHint}
            </p>

            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-1.5">
                <label className="text-[12px] text-[#a1a1a6]">
                  {t.coop.portLabel}
                </label>
                <SlateNumberStepper
                  value={hostPort}
                  min={1024}
                  max={65535}
                  step={1}
                  onChange={setHostPort}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-[12px] text-[#a1a1a6]">
                  {t.coop.roomNameLabel}
                </label>
                <input
                  type="text"
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  placeholder={t.coop.roomNamePlaceholder}
                  className="h-9 px-3 rounded-[8px] bg-[#141415] border border-[rgba(237,237,237,0.1)] focus:border-[rgba(237,237,237,0.22)] text-[14px] text-[#ededed] placeholder:text-[#85858b] t-fast"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={busy !== null || hostPort < 1024}
              className="mt-auto h-9 px-4 rounded-[8px] bg-[#ededed] hover:bg-white disabled:opacity-45 text-[#141415] text-[13px] font-medium flex items-center justify-center gap-2 t-fast active:scale-[0.97] cursor-pointer"
            >
              {busy === "host" && (
                <SlateSpinner size={13} className="text-[#141415]" />
              )}
              <span>{t.coop.startHost}</span>
            </button>
          </form>

          {/* Join card */}
          <form
            onSubmit={handleJoin}
            className="rounded-[14px] bg-[#19191b] border border-[rgba(237,237,237,0.08)] p-5 flex flex-col gap-4"
          >
            <div className="flex items-center gap-2.5">
              <Users size={17} strokeWidth={1.5} className="text-[#a1a1a6]" />
              <h2 className="text-[16px] font-medium text-[#ededed]">
                {t.coop.joinTitle}
              </h2>
            </div>
            <p className="text-[13px] text-[#a1a1a6] leading-5">
              {t.coop.joinHint}
            </p>

            <div className="flex flex-col gap-1.5">
              <label className="text-[12px] text-[#a1a1a6]">
                {t.coop.inviteCodeLabel}
              </label>
              <textarea
                rows={4}
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value)}
                placeholder={t.coop.invitePlaceholder}
                className="p-3 rounded-[8px] bg-[#141415] border border-[rgba(237,237,237,0.1)] focus:border-[rgba(237,237,237,0.22)] font-mono-num text-[12px] text-[#ededed] placeholder:text-[#626269] resize-none t-fast"
              />
            </div>

            <button
              type="submit"
              disabled={busy !== null || !joinCode.trim()}
              className="mt-auto h-9 px-4 rounded-[8px] bg-[#232325] hover:bg-[#2a2a2d] disabled:opacity-45 border border-[rgba(237,237,237,0.1)] btn-secondary-highlight text-[13px] font-medium text-[#ededed] flex items-center justify-center gap-2 t-fast active:scale-[0.97] cursor-pointer"
            >
              {busy === "join" && <SlateSpinner size={13} />}
              <span>
                {busy === "join" ? t.coop.connecting : t.coop.connect}
              </span>
            </button>
          </form>
        </div>

        {/* Quiet usage notes */}
        <section className="rounded-[14px] bg-[#19191b] border border-[rgba(237,237,237,0.08)] p-5 flex flex-col gap-2 text-[13px] text-[#a1a1a6]">
          <div>{t.coop.howItWorks1}</div>
          <div>{t.coop.howItWorks2}</div>
          <div>{t.coop.howItWorks3}</div>
          <div className="pt-2 mt-1 border-t border-[rgba(237,237,237,0.06)] text-[12px] text-[#85858b]">
            {t.coop.offlineTip}
          </div>
        </section>
      </div>
    </div>
  );
};
