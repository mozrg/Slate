import React, { useEffect, useMemo, useState } from "react";
import { Check, Download, Link2, Search, X } from "lucide-react";
import { api } from "../api";
import type {
  ImportResult,
  Instance,
  LoaderVersionOption,
  MinecraftVersionSummary,
  ModLoader,
  UrlInspectResult,
} from "../types";
import type { LocaleStrings } from "../i18n";
import { SlateSegmented, SlateSelect, SlateSpinner } from "./SlateUI";
import { formatBytes, loaderDisplayName, loaderDotColor } from "../utils/format";

const LOADERS: ModLoader[] = ["vanilla", "fabric", "neoforge", "forge", "quilt"];

interface UrlImportModalProps {
  t: LocaleStrings;
  instances: Instance[];
  activeInstance: Instance | null;
  onClose: () => void;
  onImported: (result: ImportResult) => void;
}

export const UrlImportModal: React.FC<UrlImportModalProps> = ({
  t,
  instances,
  activeInstance,
  onClose,
  onImported,
}) => {
  const [url, setUrl] = useState("");
  const [mode, setMode] = useState<"new_instance" | "into_instance">(
    instances.length === 0 ? "new_instance" : "into_instance"
  );
  const [targetInstanceId, setTargetInstanceId] = useState(
    activeInstance?.id ?? instances[0]?.id ?? ""
  );
  const [newName, setNewName] = useState("");
  const [mcVersion, setMcVersion] = useState("1.20.1");
  const [loader, setLoader] = useState<ModLoader>("forge");
  const [loaderVersion, setLoaderVersion] = useState("");
  const [versions, setVersions] = useState<MinecraftVersionSummary[]>([]);
  const [loaderVersions, setLoaderVersions] = useState<LoaderVersionOption[]>(
    []
  );
  const [loadingLoader, setLoadingLoader] = useState(false);

  const [inspecting, setInspecting] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [inspected, setInspected] = useState<UrlInspectResult | null>(null);
  const [selectedAssetUrl, setSelectedAssetUrl] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    api
      .listMinecraftVersions(false)
      .then((list) => setVersions(list))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (mode !== "new_instance" || loader === "vanilla") return;
    let cancelled = false;
    setLoadingLoader(true);
    api
      .listLoaderVersions(loader, mcVersion)
      .then((list) => {
        if (cancelled) return;
        setLoaderVersions(list);
        const pref = list.find((v) => v.stable) ?? list[0];
        setLoaderVersion(pref?.version ?? "");
      })
      .catch(() => {
        if (!cancelled) setLoaderVersions([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingLoader(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mode, loader, mcVersion]);

  const handleInspect = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!url.trim()) return;
    setInspecting(true);
    setError(null);
    setInspected(null);
    try {
      const res = await api.inspectUrlSource(url.trim());
      setInspected(res);
      const rec = res.assets.find((a) => a.recommended) ?? res.assets[0];
      setSelectedAssetUrl(rec?.downloadUrl ?? "");
      setNewName(res.title);
      if (res.suggestedMcVersion) setMcVersion(res.suggestedMcVersion);
      if (res.suggestedLoader) setLoader(res.suggestedLoader);
      if (res.isModpack || instances.length === 0) {
        setMode("new_instance");
      } else {
        setMode("into_instance");
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setInspecting(false);
    }
  };

  const handleInstall = async () => {
    if (!inspected) return;
    setInstalling(true);
    setError(null);
    try {
      const result = await api.installFromUrl({
        instanceId: mode === "into_instance" ? targetInstanceId || null : null,
        url: url.trim(),
        assetUrl: selectedAssetUrl || null,
        mode,
        newInstanceName: mode === "new_instance" ? newName || null : null,
        mcVersion: mode === "new_instance" ? mcVersion : null,
        loader: mode === "new_instance" ? loader : null,
        loaderVersion:
          mode === "new_instance" && loader !== "vanilla"
            ? loaderVersion || null
            : null,
      });
      onImported(result);
    } catch (err) {
      setError(String(err));
    } finally {
      setInstalling(false);
    }
  };

  const instanceOptions = useMemo(
    () =>
      instances.map((i) => ({
        value: i.id,
        label: i.name,
        meta: `${i.mcVersion} · ${loaderDisplayName(i.loader)}`,
        dotColor: i.accentColor || loaderDotColor(i.loader),
      })),
    [instances]
  );

  const versionOptions = useMemo(() => {
    const list = versions.map((v) => ({ value: v.id, label: v.id }));
    if (mcVersion && !list.some((o) => o.value === mcVersion)) {
      list.unshift({ value: mcVersion, label: mcVersion });
    }
    return list;
  }, [versions, mcVersion]);

  const loaderVersionOptions = useMemo(
    () =>
      loaderVersions.map((lv) => ({
        value: lv.version,
        label: lv.version,
        meta: lv.stable ? t.common.stable : undefined,
      })),
    [loaderVersions, t.common.stable]
  );

  const isModrinthModpack =
    inspected?.provider === "modrinth" && inspected.isModpack;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-6 animate-backdrop-in"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-[580px] max-h-[88vh] rounded-[16px] bg-[#19191b] border border-[rgba(237,237,237,0.12)] p-6 flex flex-col gap-5 animate-modal-in shadow-[0_24px_64px_rgba(0,0,0,0.6)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <Link2 size={17} strokeWidth={1.5} className="text-[#a1a1a6]" />
            <h2 className="text-[18px] font-medium text-[#ededed]">
              {t.import.urlTitle}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-[8px] hover:bg-[#232325] flex items-center justify-center text-[#85858b] hover:text-[#ededed] t-fast cursor-pointer"
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto flex flex-col gap-4 pr-1">
          <p className="text-[13px] text-[#a1a1a6] leading-5">
            {t.import.urlHint}
          </p>

          {/* URL input + Inspect button */}
          <form onSubmit={handleInspect} className="flex items-center gap-2">
            <input
              type="url"
              autoFocus
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://github.com/owner/repo, modrinth.com/modpack/..."
              className="flex-1 h-9 px-3 rounded-[8px] bg-[#141415] border border-[rgba(237,237,237,0.1)] focus:border-[rgba(237,237,237,0.22)] font-mono-num text-[12.5px] text-[#ededed] placeholder:text-[#626269]"
            />
            <button
              type="submit"
              disabled={inspecting || !url.trim()}
              className="h-9 px-3.5 rounded-[8px] bg-[#232325] hover:bg-[#2a2a2d] disabled:opacity-45 border border-[rgba(237,237,237,0.1)] text-[13px] font-medium text-[#ededed] flex items-center gap-2 t-fast active:scale-[0.98] cursor-pointer shrink-0"
            >
              {inspecting ? (
                <SlateSpinner size={14} className="text-[#ededed]" />
              ) : (
                <Search size={14} strokeWidth={1.5} />
              )}
              <span>{t.import.inspect}</span>
            </button>
          </form>

          {/* Inspected result preview */}
          {inspected && (
            <div className="flex flex-col gap-4 animate-slate-enter">
              <div className="rounded-[12px] bg-[#141415] border border-[rgba(237,237,237,0.08)] p-4 flex flex-col gap-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[14px] font-medium text-[#ededed] truncate">
                        {inspected.title}
                      </span>
                      {inspected.version && (
                        <span className="font-mono-num text-[11px] px-1.5 py-0.5 rounded-[4px] bg-[#232325] text-[#4cc38a]">
                          {inspected.version}
                        </span>
                      )}
                    </div>
                    <p className="text-[12px] text-[#85858b] truncate mt-0.5">
                      {inspected.subtitle}
                    </p>
                  </div>
                  <span className="font-mono-num text-[11px] text-[#85858b] shrink-0">
                    {inspected.provider}
                  </span>
                </div>

                {inspected.assets.length > 0 && (
                  <div className="flex flex-col gap-1 max-h-[150px] overflow-y-auto pt-1 border-t border-[rgba(237,237,237,0.06)]">
                    {inspected.assets.map((asset) => {
                      const chosen = asset.downloadUrl === selectedAssetUrl;
                      return (
                        <button
                          key={asset.downloadUrl}
                          type="button"
                          onClick={() => setSelectedAssetUrl(asset.downloadUrl)}
                          className={`px-3 py-2 rounded-[8px] border flex items-center justify-between gap-3 text-left t-fast cursor-pointer ${
                            chosen
                              ? "surface-active text-[#ededed]"
                              : "border-transparent hover:bg-[#19191b] text-[#a1a1a6]"
                          }`}
                        >
                          <div className="min-w-0 flex items-center gap-2">
                            <span className="w-4 flex items-center justify-center shrink-0">
                              {chosen && (
                                <Check
                                  size={14}
                                  strokeWidth={1.75}
                                  className="text-[#4cc38a]"
                                />
                              )}
                            </span>
                            <span className="font-mono-num text-[12px] truncate">
                              {asset.name}
                            </span>
                          </div>
                          <span className="font-mono-num text-[11px] text-[#85858b] shrink-0">
                            {asset.size > 0
                              ? formatBytes(asset.size)
                              : asset.detectedKind}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Mode switch: Create new instance vs Add into existing instance */}
              <SlateSegmented<"new_instance" | "into_instance">
                fullWidth
                value={mode}
                onChange={setMode}
                options={[
                  { value: "new_instance", label: t.import.modeNewInstance },
                  { value: "into_instance", label: t.import.modeIntoInstance },
                ]}
              />

              {mode === "new_instance" ? (
                <div className="flex flex-col gap-3">
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[12px] text-[#a1a1a6]">
                      {t.instances.nameLabel}
                    </label>
                    <input
                      type="text"
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      className="h-9 px-3 rounded-[8px] bg-[#141415] border border-[rgba(237,237,237,0.1)] focus:border-[rgba(237,237,237,0.22)] text-[14px] text-[#ededed] t-fast"
                    />
                  </div>

                  {!isModrinthModpack && (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="flex flex-col gap-1.5">
                          <label className="text-[12px] text-[#a1a1a6]">
                            {t.instances.mcVersionLabel}
                          </label>
                          <SlateSelect
                            value={mcVersion}
                            options={versionOptions}
                            onChange={setMcVersion}
                            searchable
                            searchPlaceholder={t.common.search}
                            mono
                          />
                        </div>

                        {loader !== "vanilla" && (
                          <div className="flex flex-col gap-1.5">
                            <div className="flex items-center justify-between">
                              <label className="text-[12px] text-[#a1a1a6]">
                                {t.instances.loaderVersionLabel}
                              </label>
                              {loadingLoader && <SlateSpinner size={12} />}
                            </div>
                            <SlateSelect
                              value={loaderVersion}
                              options={loaderVersionOptions}
                              onChange={setLoaderVersion}
                              disabled={
                                loadingLoader || loaderVersions.length === 0
                              }
                              placeholder={
                                loadingLoader
                                  ? t.common.loading
                                  : t.instances.autoJava
                              }
                              mono
                            />
                          </div>
                        )}
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <label className="text-[12px] text-[#a1a1a6]">
                          {t.instances.loaderLabel}
                        </label>
                        <div className="grid grid-cols-5 gap-1.5">
                          {LOADERS.map((ldr) => {
                            const active = loader === ldr;
                            return (
                              <button
                                key={ldr}
                                type="button"
                                onClick={() => setLoader(ldr)}
                                className={`h-9 px-2 rounded-[8px] border flex items-center justify-center gap-1.5 text-[12px] t-fast active:scale-[0.97] cursor-pointer ${
                                  active
                                    ? "surface-active text-[#ededed] font-medium"
                                    : "bg-[#141415] border-[rgba(237,237,237,0.08)] text-[#a1a1a6] hover:text-[#ededed]"
                                }`}
                              >
                                <span
                                  className="w-1.5 h-1.5 rounded-full shrink-0"
                                  style={{ backgroundColor: loaderDotColor(ldr) }}
                                />
                                <span className="truncate">
                                  {loaderDisplayName(ldr)}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </>
                  )}
                </div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  <label className="text-[12px] text-[#a1a1a6]">
                    {t.browse.targetInstance}
                  </label>
                  <SlateSelect
                    value={targetInstanceId}
                    options={instanceOptions}
                    onChange={setTargetInstanceId}
                    placeholder={t.browse.noTargetInstance}
                  />
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="p-3 rounded-[8px] bg-[#e5484d]/10 border border-[#e5484d]/25 text-[12px] text-[#e5484d]">
              {error}
            </div>
          )}
        </div>

        <div className="pt-2 border-t border-[rgba(237,237,237,0.08)] flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 rounded-[8px] hover:bg-[#232325] text-[13px] text-[#a1a1a6] hover:text-[#ededed] t-fast cursor-pointer"
          >
            {t.common.cancel}
          </button>
          <button
            type="button"
            disabled={
              installing ||
              !inspected ||
              (mode === "into_instance" && !targetInstanceId) ||
              (inspected.provider !== "modrinth" && !selectedAssetUrl)
            }
            onClick={handleInstall}
            className="h-9 px-4 rounded-[8px] bg-[#ededed] hover:bg-white disabled:opacity-45 text-[#141415] text-[13px] font-medium flex items-center gap-2 t-fast active:scale-[0.98] cursor-pointer"
          >
            {installing ? (
              <SlateSpinner size={14} className="text-[#141415]" />
            ) : (
              <Download size={14} strokeWidth={1.75} />
            )}
            <span>
              {installing
                ? t.common.installing
                : mode === "new_instance"
                  ? t.import.modeNewInstance
                  : t.common.install}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
