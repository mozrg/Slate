import React from "react";
import { ArrowUpCircle, Link2, Minus, Radio, Square, X } from "lucide-react";
import { api } from "../api";
import type {
  CoopStatus,
  DownloadProgressEvent,
  Instance,
  NavPage,
  UpdateInfo,
} from "../types";
import type { LocaleStrings } from "../i18n";
import { formatSpeed } from "../utils/format";
import { SlateSpinner } from "./SlateUI";

interface TitleBarProps {
  t: LocaleStrings;
  activePage: NavPage;
  runningInstance: Instance | undefined;
  coopStatus: CoopStatus;
  activeDownload: DownloadProgressEvent | null;
  updateInfo: UpdateInfo | null;
  onOpenConsole: () => void;
  onOpenCoop: () => void;
  onOpenUrlImport: () => void;
  onOpenUpdates: () => void;
}

export const TitleBar: React.FC<TitleBarProps> = ({
  t,
  activePage,
  runningInstance,
  coopStatus,
  activeDownload,
  updateInfo,
  onOpenConsole,
  onOpenCoop,
  onOpenUrlImport,
  onOpenUpdates,
}) => {
  const pageTitle =
    activePage === "instances"
      ? t.nav.instances
      : activePage === "browse"
        ? t.nav.browse
        : activePage === "coop"
          ? t.nav.coop
          : activePage === "accounts"
            ? t.nav.accounts
            : activePage === "console"
              ? t.nav.console
              : t.nav.settings;

  return (
    <header
      data-tauri-drag-region
      className="h-11 shrink-0 bg-[#0f0f10] border-b border-[rgba(237,237,237,0.08)] flex items-center justify-between pl-4 pr-2 select-none"
    >
      {/* Left context breadcrumb + live telemetry */}
      <div
        data-tauri-drag-region
        className="flex items-center gap-3 min-w-0 text-[12px]"
      >
        <div
          data-tauri-drag-region
          className="flex items-center gap-2 text-[#85858b]"
        >
          <span
            data-tauri-drag-region
            className="font-mono-num text-[#a1a1a6]"
          >
            Slate
          </span>
          <span data-tauri-drag-region className="text-[#4a4a50]">
            /
          </span>
          <span data-tauri-drag-region className="text-[#ededed]">
            {pageTitle}
          </span>
        </div>

        {/* Live process / download telemetry pill */}
        {activeDownload && !activeDownload.done ? (
          <div className="h-6 px-2.5 rounded-[6px] bg-[#19191b] border border-[rgba(237,237,237,0.08)] flex items-center gap-2 font-mono-num text-[11px] text-[#ededed] animate-slate-enter">
            <SlateSpinner size={12} />
            <span className="truncate max-w-[160px]">{activeDownload.stage}</span>
            {activeDownload.totalFiles > 0 && (
              <span className="text-[#85858b]">
                {activeDownload.completedFiles}/{activeDownload.totalFiles}
              </span>
            )}
            {activeDownload.speedBytesPerSec > 0 && (
              <span className="text-[#4cc38a]">
                {formatSpeed(activeDownload.speedBytesPerSec)}
              </span>
            )}
          </div>
        ) : runningInstance ? (
          <button
            type="button"
            onClick={onOpenConsole}
            className="h-6 px-2.5 rounded-[6px] bg-[#19191b] hover:bg-[#232325] border border-[rgba(237,237,237,0.08)] flex items-center gap-2 font-mono-num text-[11px] text-[#ededed] t-fast active:scale-[0.98] cursor-pointer"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-[#4cc38a]" />
            <span>{runningInstance.name}</span>
            <span className="text-[#85858b]">{runningInstance.mcVersion}</span>
          </button>
        ) : null}

        {/* Active P2P Coop indicator */}
        {coopStatus.mode !== "idle" && (
          <button
            type="button"
            onClick={onOpenCoop}
            className="h-6 px-2.5 rounded-[6px] bg-[#19191b] hover:bg-[#232325] border border-[#4cc38a]/30 flex items-center gap-1.5 font-mono-num text-[11px] text-[#4cc38a] t-fast active:scale-[0.98] cursor-pointer animate-slate-enter"
          >
            <Radio size={12} strokeWidth={1.5} />
            <span>
              {coopStatus.mode === "host"
                ? `P2P · ${coopStatus.connectedPeers}`
                : `127.0.0.1:${coopStatus.localPort}`}
            </span>
          </button>
        )}
      </div>

      {/* Right quick actions + bespoke window controls */}
      <div className="flex items-center gap-1.5">
        {updateInfo?.hasUpdate && (
          <button
            type="button"
            onClick={onOpenUpdates}
            className="h-7 px-2.5 rounded-[6px] bg-[#4cc38a]/12 hover:bg-[#4cc38a]/20 border border-[#4cc38a]/30 text-[11px] font-mono-num text-[#4cc38a] flex items-center gap-1.5 t-fast active:scale-[0.97] cursor-pointer animate-slate-enter"
          >
            <ArrowUpCircle size={13} strokeWidth={1.5} />
            <span>v{updateInfo.latestVersion}</span>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenUrlImport}
          title={t.import.urlTitle}
          className="h-7 px-2.5 rounded-[6px] bg-[#19191b] hover:bg-[#232325] border border-[rgba(237,237,237,0.08)] text-[12px] text-[#a1a1a6] hover:text-[#ededed] flex items-center gap-1.5 t-fast active:scale-[0.97] cursor-pointer"
        >
          <Link2 size={13} strokeWidth={1.5} />
          <span className="hidden sm:inline">{t.import.addByUrl}</span>
        </button>

        <div className="w-px h-4 bg-[rgba(237,237,237,0.08)] mx-1" />

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => api.window.minimize()}
            aria-label="Minimize"
            className="w-8 h-7 rounded-[6px] flex items-center justify-center text-[#85858b] hover:text-[#ededed] hover:bg-[#19191b] active:scale-[0.94] t-fast cursor-pointer"
          >
            <Minus size={14} strokeWidth={1.5} />
          </button>
          <button
            type="button"
            onClick={() => api.window.toggleMaximize()}
            aria-label="Maximize"
            className="w-8 h-7 rounded-[6px] flex items-center justify-center text-[#85858b] hover:text-[#ededed] hover:bg-[#19191b] active:scale-[0.94] t-fast cursor-pointer"
          >
            <Square size={11} strokeWidth={1.5} />
          </button>
          <button
            type="button"
            onClick={() => api.window.close()}
            aria-label="Close"
            className="w-8 h-7 rounded-[6px] flex items-center justify-center text-[#85858b] hover:text-[#ededed] hover:bg-[#e5484d]/22 active:scale-[0.94] t-fast cursor-pointer"
          >
            <X size={14} strokeWidth={1.5} />
          </button>
        </div>
      </div>
    </header>
  );
};
