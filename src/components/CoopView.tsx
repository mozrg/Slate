import {Friends} from "./Friends";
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
import type { CoopStatus, Instance, LanguageCode } from "../types";
import type { LocaleStrings } from "../i18n";
import { SlateNumberStepper, SlateSpinner } from "./SlateUI";
import { formatBytes } from "../utils/format";

const guides = {
  ru: [
    "Запустите одинаковые версии Minecraft Java, загрузчика и модов. У игроков должны быть разные имена.",
    "Хозяин открывает одиночный мир. Нажмите Esc → Открыть для сети → Открыть мир для сети. Запомните порт из чата.",
    "Вернитесь в Slate. В разделе «Создать комнату» сверьте «Локальный порт Minecraft» с числом из чата. Если порт отличается, введите его вручную. Нажмите «Открыть доступ друзьям».",
    "Скопируйте весь код SLATE-… и отправьте другу лично. Оставьте мир и Slate открытыми.",
    "Друг открывает «Совместная игра» в Slate, вставляет код в поле «Код приглашения» и нажимает «Подключиться».",
    "Друг открывает «Сетевая игра» в Minecraft и выбирает мир Slate. Если мира нет, друг нажимает «Прямое подключение» и вставляет адрес из своего Slate.",
    "Не получается? Проверьте порт в чате и версии модов. После повторного открытия мира создайте комнату заново и отправьте свежий код. Когда закончите, остановите сессию.",
  ],
  en: [
    "Use matching Minecraft Java, loader and mod versions. Choose different player names.",
    "Host: enter a single-player world. Press Esc → Open to LAN → Start LAN World. Note the port in chat.",
    "Return to Slate, use the detected port or enter the one from chat, then start hosting.",
    "Send the complete SLATE-… code privately. Keep Slate and the world open.",
    "Friend: open Co-op in Slate, paste the invitation into the join panel and connect.",
    "In Minecraft select Multiplayer → Slate world → Join Server. If missing, use Direct Connection with the address shown in the guest’s Slate.",
    "Check the port and mod versions. Reopening the world requires a new room and code. Stop the session when done.",
  ],
  uk: [
    "Запустіть однакові версії Minecraft Java, завантажувача та модів. Імена гравців мають відрізнятися.",
    "Хазяїн відкриває одиночний світ. Esc → Відкрити для мережі → Запустити світ. Порт з’явиться в чаті.",
    "Поверніться до Slate. Виберіть знайдений порт або введіть його з чату й відкрийте кімнату.",
    "Надішліть другові весь код SLATE-… приватно. Не закривайте світ і Slate.",
    "Друг відкриває спільну гру у Slate, вставляє код у форму приєднання та підключається.",
    "У Minecraft виберіть мережеву гру та світ Slate. Якщо його немає, скористайтеся прямим підключенням за адресою зі Slate друга.",
    "Перевірте порт і моди. Після перезапуску світу створіть кімнату й надішліть новий код. Після гри зупиніть сесію.",
  ],
  de: [
    "Nutzt dieselbe Minecraft-Java-, Loader- und Mod-Version und verschiedene Spielernamen.",
    "Host: Einzelspielerwelt öffnen. Esc → Im LAN öffnen → LAN-Welt starten. Port im Chat merken.",
    "Zurück zu Slate wechseln, erkannten Port übernehmen oder aus dem Chat eingeben und Raum öffnen.",
    "Den vollständigen SLATE-… Code privat senden. Welt und Slate offen lassen.",
    "Gast: In Slate den Koop-Bereich öffnen, den Code einfügen und verbinden.",
    "In Minecraft Mehrspieler → Slate-Welt → Beitreten wählen. Fehlt die Welt, über Direktverbindung die Adresse aus Slate auf dem Gast-PC verwenden.",
    "Port und Mods prüfen. Nach einem Neustart der Welt einen neuen Raum und Code erstellen. Nach dem Spiel Sitzung beenden.",
  ],
};

interface CoopViewProps {
  lang: LanguageCode;
  t: LocaleStrings;
  status: CoopStatus;
  detectedLanPort: number | null;
  activeInstance: Instance | null;
  launch:(i:Instance,address:string)=>void;
  imported:(i:Instance)=>void;
  onStatusChanged: (st: CoopStatus) => void;
}

export const CoopView: React.FC<CoopViewProps> = ({
  t,
  lang,
  status,
  detectedLanPort,
  activeInstance,
  onStatusChanged, launch, imported,
}) => {
  const [hostPort, setHostPort] = useState<number>(detectedLanPort ?? 25565);
  React.useEffect(() => {
    if (detectedLanPort) setHostPort(detectedLanPort);
  }, [detectedLanPort]);
  const [roomName, setRoomName] = useState(
    activeInstance ? activeInstance.name : "Slate World"
  );
  const [joinCode, setJoinCode] = useState("");
  const [busy, setBusy] = useState<"host" | "join" | "stop" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch (err) {
      setError(String(err));
      return;
    }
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

  const guide = guides[lang];
  const step = status.mode === "guest" ? 5 : status.mode === "host"
    ? (status.connectedPeers ? 5 : 3) : detectedLanPort ? 2 : 0;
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

        {activeInstance && <Friends active={activeInstance} status={status} joined={onStatusChanged} launch={launch} imported={imported}/>}
        <section className="rounded-[14px] bg-[#19191b] border border-white/10 p-5 space-y-4">
          {isActive && <div className="flex items-start gap-3 text-sm text-[#ededed]">
            <span className="font-mono-num text-[#4cc38a] shrink-0">{step + 1} / 6</span>
            <span>{guide[step]} {status.mode === "guest" && status.localPort &&
              <strong className="font-mono-num text-[#4cc38a]">127.0.0.1:{status.localPort}</strong>}</span>
          </div>}
          <details open={!isActive}>
            <summary className="cursor-pointer text-[13px] text-[#a1a1a6] hover:text-white">
              {t.coop.hostTitle} → {t.coop.joinTitle}
            </summary>
            <ol className="mt-4 flex flex-col gap-3">
              {guide.slice(0, 6).map((text, i) => (
                <React.Fragment key={i}>
                {(i === 1 || i === 4) && <li className="text-[13px] font-medium text-[#ededed] border-t border-white/10 pt-3">{i === 1 ? t.coop.hostTitle : t.coop.joinTitle}</li>}
                <li key={i} className="flex items-start gap-3 text-[14px] leading-6 text-[#a1a1a6]">
                  <span className="rounded-full bg-[#232325] text-[#4cc38a] size-6 shrink-0 grid place-items-center font-mono-num">{i+1}</span>
                  <span>{text}</span>
                </li>
                </React.Fragment>
              ))}
            </ol>
            <p className="border-t border-white/10 pt-3 mt-4 text-[12px] text-[#a1a1a6]">{guide[6]}</p>
          </details>
        </section>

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
        {!isActive && <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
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
        </div>}
      </div>
    </div>
  );
};
