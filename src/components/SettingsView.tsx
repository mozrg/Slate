import React, { useState } from "react";
import {
  ArrowUpCircle,
  Check,
  Download,
  ExternalLink,
  FolderOpen,
  RefreshCw,
} from "lucide-react";
import { Appearance, appearanceLabel } from "./Appearance";
import { GameOptions } from "./GameOptions";
import type { Instance } from "../types";
import { listen } from "@tauri-apps/api/event";
import { UpdateDialog, type UpdateProgress } from "./UpdateDialog";
import { api } from "../api";
import type {
  AppConfig,
  JavaRuntime,
  LanguageCode,
  SystemInfo,
  UpdateInfo,
} from "../types";
import { LOCALES, type LocaleStrings } from "../i18n";
import { SlateSegmented, SlateSlider, SlateSpinner } from "./SlateUI";
import { formatBytes } from "../utils/format";

interface SettingsViewProps {
  instances: Instance[];
  t: LocaleStrings;
  config: AppConfig;
  appVersion: string;
  systemInfo: SystemInfo | null;
  javaRuntimes: JavaRuntime[];
  updateInfo: UpdateInfo | null;
  checkingUpdates: boolean;
  onCheckUpdates: () => Promise<void>;
  onSaveConfig: (cfg: AppConfig) => Promise<void>;
  onRefreshJava: () => Promise<void>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  instances,
  t,
  config,
  appVersion,
  systemInfo,
  javaRuntimes,
  updateInfo,
  checkingUpdates,
  onCheckUpdates,
  onSaveConfig,
  onRefreshJava,
}) => {
  const [category, setCategory] = useState(updateInfo?.hasUpdate ? "updates" : "appearance");
  const [draft, setDraft] = useState<AppConfig>(config);
  const [savedFlag, setSavedFlag] = useState(false);
  const [downloadingJava, setDownloadingJava] = useState<number | null>(null);
  const [javaError, setJavaError] = useState<string | null>(null);
  const [progress, setProgress] = useState<UpdateProgress | null>(null);
  const installingUpdate = progress !== null;
  const [updateError, setUpdateError] = useState<string | null>(null);

  const commit = async (next: AppConfig) => {
    setDraft(next);
    await onSaveConfig(next);
    setSavedFlag(true);
    setTimeout(() => setSavedFlag(false), 1500);
  };

  const handleDownloadJava = async (major: number) => {
    setDownloadingJava(major);
    setJavaError(null);
    try {
      await api.downloadJavaRuntime(major);
      await onRefreshJava();
    } catch (err) {
      setJavaError(String(err));
    } finally {
      setDownloadingJava(null);
    }
  };

  const handleInstallUpdate = async () => {
    if (!updateInfo?.downloadUrl || !updateInfo.assetName) {
      if (updateInfo?.releaseUrl) api.openExternal(updateInfo.releaseUrl);
      return;
    }
    if (installingUpdate) return;
    setProgress({ stage: "prepare", total: updateInfo.assetSize, bytes: 0, speed: 0 });
    setUpdateError(null);
    const cleanup: Array<() => void> = [];
    let sample = { at: performance.now(), bytes: 0, speed: 0 };
    try {
      cleanup.push(await api.onDownloadProgress(event => {
        if (event.taskId !== "slate-update" || event.done) return;
        const bytes = event.downloadedBytes;
        const at = performance.now();
        if (bytes < sample.bytes) sample = { at, bytes, speed: 0 };
        if (at - sample.at >= 400) {
          sample = { at, bytes, speed: (bytes - sample.bytes) * 1000 / (at - sample.at) };
        }
        setProgress({ stage: "download", total: event.totalBytes, bytes, speed: sample.speed });
      }));
      cleanup.push(await listen<"verify" | "restart">("update-phase", ({ payload }) => {
        setProgress(prev => prev && { ...prev, stage: payload, bytes: prev.total });
      }));
      await api.downloadAndInstallUpdate(updateInfo.latestVersion);
    } catch (err) {
      setUpdateError(String(err));
      setProgress(null);
    } finally {
      cleanup.forEach(stop => stop());
    }
  };

  const maxRam = systemInfo
    ? Math.min(
        16384,
        Math.max(4096, Math.floor((systemInfo.totalMemoryMb * 0.75) / 512) * 512)
      )
    : 12288;

  return (
    <div className="h-full overflow-y-auto px-8 py-6 animate-page-enter">
      {progress && updateInfo && <UpdateDialog lang={config.language} info={updateInfo} progress={progress}/>}
      <div className="max-w-[920px] mx-auto flex flex-col gap-6 pb-8">
        <div className="flex items-center justify-between">
          <h1 className="text-[28px] leading-[1.15] font-medium text-[#ededed] tracking-[-0.015em]">
            {t.settings.title}
          </h1>
          {savedFlag && (
            <span className="text-[12px] font-mono-num text-[#4cc38a] flex items-center gap-1.5 animate-slate-enter">
              <Check size={14} strokeWidth={1.5} />
              <span>{t.common.saved}</span>
            </span>
          )}
        </div>

        <nav className="flex items-center gap-1 flex-wrap p-1 bg-[#19191b] rounded-xl border border-white/10">
          {[
            ["appearance", appearanceLabel(config.language)],
            ["game", "Minecraft"],
            ["java", t.settings.javaSection],
            ["downloads", t.settings.downloadsSection],
            ["updates", t.updater.sectionTitle],
          ].map(([id, label]) => (
            <button key={id} type="button" aria-pressed={category === id}
              onClick={() => setCategory(id)}
              className="flex-1 px-3 py-2 text-[13px] rounded-lg whitespace-nowrap cursor-pointer text-[#a1a1a6] hover:text-white aria-pressed:text-white aria-pressed:bg-[#232325]">
              {label}{id === "updates" && updateInfo?.hasUpdate && <span className="ml-2 text-[#4cc38a]">●</span>}
            </button>
          ))}
        </nav>
        {category === "appearance" && <Appearance lang={config.language}/>}
        {category === "game" && <GameOptions instances={instances} />}

        {/* Slate Auto-Updater (GitHub Releases mozrg/Slate) */}
        {category === "updates" && <section className="rounded-[14px] bg-[#19191b] border border-[rgba(237,237,237,0.08)] p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div>
              <div className="flex items-center gap-2.5">
                <h2 className="text-[15px] font-medium text-[#ededed]">
                  {t.updater.sectionTitle}
                </h2>
                <span className="font-mono-num text-[12px] text-[#85858b]">
                  v{appVersion}
                </span>
              </div>
              <p className="text-[12px] text-[#85858b] mt-0.5">
                {updateInfo
                  ? updateInfo.hasUpdate
                    ? `${t.updater.available} v${updateInfo.latestVersion}`
                    : t.updater.upToDate
                  : "github.com/mozrg/Slate"}
              </p>
            </div>

            <div className="flex items-center gap-2">
              {updateInfo?.hasUpdate && (
                <button
                  type="button"
                  disabled={installingUpdate}
                  onClick={handleInstallUpdate}
                  className="h-8 px-3.5 rounded-[8px] bg-[#ededed] hover:bg-white disabled:opacity-55 text-[#141415] text-[12px] font-medium flex items-center gap-1.5 t-fast active:scale-[0.97] cursor-pointer"
                >
                  {installingUpdate ? (
                    <SlateSpinner size={13} className="text-[#141415]" />
                  ) : (
                    <ArrowUpCircle size={14} strokeWidth={1.75} />
                  )}
                  <span>
                    {installingUpdate
                      ? t.updater.downloading
                      : t.updater.installUpdate}
                    {updateInfo.assetSize > 0 && !installingUpdate
                      ? ` (${formatBytes(updateInfo.assetSize)})`
                      : ""}
                  </span>
                </button>
              )}

              <button
                type="button"
                disabled={checkingUpdates}
                onClick={onCheckUpdates}
                className="h-8 px-3 rounded-[8px] bg-[#232325] hover:bg-[#2a2a2d] disabled:opacity-55 border border-[rgba(237,237,237,0.1)] text-[12px] text-[#ededed] flex items-center gap-1.5 t-fast active:scale-[0.97] cursor-pointer"
              >
                {checkingUpdates ? (
                  <SlateSpinner size={13} />
                ) : (
                  <RefreshCw size={13} strokeWidth={1.5} />
                )}
                <span>
                  {checkingUpdates ? t.updater.checking : t.updater.checkUpdates}
                </span>
              </button>
            </div>
          </div>

          {updateInfo?.hasUpdate && updateInfo.releaseNotes && (
            <div className="p-3.5 rounded-[10px] bg-[#141415] border border-[rgba(237,237,237,0.06)] flex flex-col gap-2 animate-slate-enter">
              <div className="flex items-center justify-between text-[12px]">
                <span className="font-medium text-[#ededed]">
                  {updateInfo.releaseName}
                </span>
                <button
                  type="button"
                  onClick={() => api.openExternal(updateInfo.releaseUrl)}
                  className="text-[#85858b] hover:text-[#ededed] flex items-center gap-1 t-fast cursor-pointer"
                >
                  <span>{t.updater.viewRelease}</span>
                  <ExternalLink size={12} strokeWidth={1.5} />
                </button>
              </div>
              <pre className="font-mono-num text-[11.5px] text-[#a1a1a6] whitespace-pre-wrap leading-5 max-h-32 overflow-y-auto">
                {updateInfo.releaseNotes}
              </pre>
            </div>
          )}

          {updateError && (
            <div className="text-[12px] text-[#e5484d]">{updateError}</div>
          )}
        </section>}

        {/* Language (animated segmented control) */}
        {category === "appearance" && <section className="rounded-[14px] bg-[#19191b] border border-[rgba(237,237,237,0.08)] p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div>
              <h2 className="text-[15px] font-medium text-[#ededed]">
                {t.settings.languageSection}
              </h2>
              <p className="text-[12px] text-[#85858b] mt-0.5">
                {t.settings.languageHint}
              </p>
            </div>
            <SlateSegmented<LanguageCode>
              value={draft.language}
              onChange={(code) => commit({ ...draft, language: code })}
              options={[
                { value: "ru", label: LOCALES.ru.languageName },
                { value: "en", label: LOCALES.en.languageName },
                { value: "uk", label: LOCALES.uk.languageName },
                { value: "de", label: LOCALES.de.languageName },
              ]}
            />
          </div>
        </section>}

        {/* Java & Memory */}
        {category === "java" && <section className="rounded-[14px] bg-[#19191b] border border-[rgba(237,237,237,0.08)] p-5 flex flex-col gap-5">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-medium text-[#ededed]">
              {t.settings.javaSection}
            </h2>
            <button
              type="button"
              onClick={onRefreshJava}
              className="h-8 px-2.5 rounded-[8px] hover:bg-[#232325] text-[12px] text-[#a1a1a6] hover:text-[#ededed] flex items-center gap-1.5 t-fast active:scale-[0.97] cursor-pointer"
            >
              <RefreshCw size={13} strokeWidth={1.5} />
              <span>{t.common.refresh}</span>
            </button>
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between text-[12px] text-[#85858b] flex-wrap gap-2">
              <span>{t.settings.detectedRuntimes}</span>
              <div className="flex items-center gap-1.5">
                {[25, 21, 17, 11, 8].map((ver) => (
                  <button
                    key={ver}
                    type="button"
                    disabled={downloadingJava !== null}
                    onClick={() => handleDownloadJava(ver)}
                    className="h-7 px-2.5 rounded-[6px] bg-[#232325] hover:bg-[#2a2a2d] disabled:opacity-45 border border-[rgba(237,237,237,0.08)] text-[11px] font-mono-num text-[#ededed] flex items-center gap-1.5 t-fast active:scale-[0.97] cursor-pointer"
                  >
                    {downloadingJava === ver ? (
                      <SlateSpinner size={12} />
                    ) : (
                      <Download size={12} strokeWidth={1.5} />
                    )}
                    <span>
                      {downloadingJava === ver
                        ? t.common.loading
                        : `${t.settings.downloadTemurin} ${ver}`}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {javaError && (
              <div className="text-[12px] text-[#e5484d]">{javaError}</div>
            )}

            {javaRuntimes.length === 0 ? (
              <div className="p-4 rounded-[10px] bg-[#141415] border border-[rgba(237,237,237,0.06)] text-[13px] text-[#85858b]">
                {t.settings.noJavaFound}
              </div>
            ) : (
              <div className="flex flex-col gap-1.5">
                {javaRuntimes.map((rt) => (
                  <div
                    key={rt.path}
                    className="px-3.5 py-2.5 rounded-[8px] bg-[#141415] border border-[rgba(237,237,237,0.06)] flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-[13px] text-[#ededed]">
                        <span className="font-mono-num font-medium">
                          Java {rt.majorVersion}
                        </span>
                        <span className="text-[#85858b] font-mono-num text-[12px]">
                          {rt.version}
                        </span>
                        <span className="text-[#a1a1a6] text-[12px]">
                          {rt.vendor}
                        </span>
                      </div>
                      <div className="font-mono-num text-[11px] text-[#85858b] truncate mt-0.5">
                        {rt.path}
                      </div>
                    </div>
                    <span className="font-mono-num text-[11px] text-[#85858b] shrink-0">
                      {rt.arch}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Default RAM (custom slider) */}
          <div className="flex flex-col gap-1 pt-2 border-t border-[rgba(237,237,237,0.06)]">
            <div className="flex items-center justify-between text-[13px]">
              <span className="text-[#ededed]">
                {t.settings.defaultMemoryLabel}
              </span>
              <span className="font-mono-num text-[#ededed]">
                {draft.defaultMemoryMb} {t.common.mb}
                {systemInfo
                  ? ` / ${Math.round(systemInfo.totalMemoryMb / 1024)} ${t.common.gb} (${t.settings.systemMemoryNote})`
                  : ""}
              </span>
            </div>
            <SlateSlider
              min={1024}
              max={maxRam}
              step={512}
              value={draft.defaultMemoryMb}
              onChange={(val) => setDraft({ ...draft, defaultMemoryMb: val })}
              onCommit={(val) => commit({ ...draft, defaultMemoryMb: val })}
            />
          </div>

          {/* Default JVM args */}
          <div className="flex flex-col gap-1.5">
            <label className="text-[12px] text-[#a1a1a6]">
              {t.settings.defaultJvmLabel}
            </label>
            <textarea
              rows={2}
              value={draft.defaultJvmArgs}
              onChange={(e) =>
                setDraft({ ...draft, defaultJvmArgs: e.target.value })
              }
              onBlur={() => commit(draft)}
              className="p-2.5 rounded-[8px] bg-[#141415] border border-[rgba(237,237,237,0.1)] focus:border-[rgba(237,237,237,0.22)] font-mono-num text-[12px] text-[#ededed] resize-none t-fast"
            />
          </div>
        </section>}

        {/* Downloads & Storage */}
        {category === "downloads" && <section className="rounded-[14px] bg-[#19191b] border border-[rgba(237,237,237,0.08)] p-5 flex flex-col gap-4">
          <h2 className="text-[15px] font-medium text-[#ededed]">
            {t.settings.downloadsSection}
          </h2>

          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-[13px]">
              <div>
                <div className="text-[#ededed]">
                  {t.settings.concurrencyLabel}
                </div>
                <div className="text-[12px] text-[#85858b]">
                  {t.settings.concurrencyHint}
                </div>
              </div>
              <span className="font-mono-num text-[14px] text-[#4cc38a]">
                {draft.maxConcurrentDownloads} {t.common.threads}
              </span>
            </div>
            <SlateSlider
              min={4}
              max={48}
              step={4}
              value={draft.maxConcurrentDownloads}
              onChange={(val) =>
                setDraft({ ...draft, maxConcurrentDownloads: val })
              }
              onCommit={(val) =>
                commit({ ...draft, maxConcurrentDownloads: val })
              }
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-[rgba(237,237,237,0.06)]">
            <div className="p-3 rounded-[10px] bg-[#141415] border border-[rgba(237,237,237,0.06)] flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[12px] text-[#a1a1a6]">
                  {t.settings.dataDirLabel}
                </div>
                <div className="font-mono-num text-[11px] text-[#85858b] truncate mt-0.5">
                  {config.dataDir}
                </div>
              </div>
              <button
                type="button"
                onClick={() => api.openFolder("data")}
                className="w-8 h-8 rounded-[6px] hover:bg-[#232325] flex items-center justify-center text-[#a1a1a6] hover:text-[#ededed] shrink-0 t-fast active:scale-[0.94] cursor-pointer"
              >
                <FolderOpen size={15} strokeWidth={1.5} />
              </button>
            </div>

            {systemInfo?.dotMinecraftExists && (
              <div className="p-3 rounded-[10px] bg-[#141415] border border-[rgba(237,237,237,0.06)] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[12px] text-[#a1a1a6]">
                    {t.settings.dotMinecraftLabel}
                  </div>
                  <div className="font-mono-num text-[11px] text-[#85858b] truncate mt-0.5">
                    {systemInfo.dotMinecraftPath}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => api.openFolder("dot_minecraft")}
                  className="w-8 h-8 rounded-[6px] hover:bg-[#232325] flex items-center justify-center text-[#a1a1a6] hover:text-[#ededed] shrink-0 t-fast active:scale-[0.94] cursor-pointer"
                >
                  <FolderOpen size={15} strokeWidth={1.5} />
                </button>
              </div>
            )}
          </div>
        </section>}
      </div>
    </div>
  );
};
