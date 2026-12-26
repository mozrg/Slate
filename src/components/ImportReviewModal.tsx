import React, { useEffect, useMemo, useState } from "react";
import { FileArchive, Layers, Package, X } from "lucide-react";
import { api } from "../api";
import type {
  ContentKind,
  ImportResult,
  InspectedFile,
  Instance,
  LoaderVersionOption,
  MinecraftVersionSummary,
  ModLoader,
} from "../types";
import type { LocaleStrings } from "../i18n";
import { SlateSegmented, SlateSelect, SlateSpinner } from "./SlateUI";
import { formatBytes, loaderDisplayName, loaderDotColor } from "../utils/format";

const LOADERS: ModLoader[] = ["vanilla", "fabric", "neoforge", "forge", "quilt"];

interface ImportReviewModalProps {
  t: LocaleStrings;
  files: InspectedFile[];
  instances: Instance[];
  activeInstance: Instance | null;
  onClose: () => void;
  onCompleted: (result: ImportResult) => void;
}

export const ImportReviewModal: React.FC<ImportReviewModalProps> = ({
  t,
  files,
  instances,
  activeInstance,
  onClose,
  onCompleted,
}) => {
  const primary = files[0];
  const defaultIsPack = Boolean(primary?.isModpack) || instances.length === 0;

  const [mode, setMode] = useState<"new_instance" | "into_instance">(
    defaultIsPack ? "new_instance" : "into_instance"
  );
  const [newName, setNewName] = useState(primary?.suggestedName || "Imported Pack");
  const [mcVersion, setMcVersion] = useState(primary?.suggestedMcVersion || "1.20.1");
  const [loader, setLoader] = useState<ModLoader>(primary?.suggestedLoader || "forge");
  const [loaderVersion, setLoaderVersion] = useState(
    primary?.suggestedLoaderVersion || ""
  );
  const [versions, setVersions] = useState<MinecraftVersionSummary[]>([]);
  const [loaderVersions, setLoaderVersions] = useState<LoaderVersionOption[]>([]);
  const [loadingLoader, setLoadingLoader] = useState(false);

  const [targetInstanceId, setTargetInstanceId] = useState(
    activeInstance?.id ?? instances[0]?.id ?? ""
  );
  const [contentKind, setContentKind] = useState<ContentKind>(
    primary?.detectedKind === "shader"
      ? "shader"
      : primary?.detectedKind === "resourcepack"
        ? "resourcepack"
        : "mod"
  );
  const [importing, setImporting] = useState(false);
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
    if (mode !== "new_instance" || loader === "vanilla" || primary?.detectedKind === "modrinth_pack") {
      return;
    }
    let cancelled = false;
    setLoadingLoader(true);
    api
      .listLoaderVersions(loader, mcVersion)
      .then((list) => {
        if (cancelled) return;
        setLoaderVersions(list);
        const pref = list.find((v) => v.stable) ?? list[0];
        if (!primary?.suggestedLoaderVersion || loader !== primary.suggestedLoader) {
          setLoaderVersion(pref?.version ?? "");
        }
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

  const kindBadge = (k: string) => {
    if (k === "modrinth_pack" || k === "curseforge_pack" || k === "folder_modpack") {
      return t.import.detectedModpack;
    }
    if (k === "mod") return t.import.detectedMods;
    if (k === "shader") return t.import.detectedShader;
    return t.import.detectedResourcepack;
  };

  const handleConfirm = async () => {
    setImporting(true);
    setError(null);
    try {
      const res = await api.executeImportPlan({
        paths: files.map((f) => f.path),
        mode,
        targetInstanceId: mode === "into_instance" ? targetInstanceId : null,
        contentKind: mode === "into_instance" ? contentKind : null,
        newInstanceName: mode === "new_instance" ? newName : null,
        mcVersion: mode === "new_instance" ? mcVersion : null,
        loader: mode === "new_instance" ? loader : null,
        loaderVersion:
          mode === "new_instance" && loader !== "vanilla" ? loaderVersion || null : null,
      });
      onCompleted(res);
    } catch (err) {
      setError(String(err));
    } finally {
      setImporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-6 animate-backdrop-in"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-[600px] max-h-[86vh] rounded-[16px] bg-[#19191b] border border-[rgba(237,237,237,0.14)] p-6 flex flex-col gap-5 animate-modal-in shadow-[0_24px_64px_rgba(0,0,0,0.65)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            {primary?.isModpack ? (
              <Layers size={18} strokeWidth={1.5} className="text-[#4cc38a]" />
            ) : (
              <FileArchive size={18} strokeWidth={1.5} className="text-[#a1a1a6]" />
            )}
            <h2 className="text-[18px] font-medium text-[#ededed]">
              {t.import.reviewTitle}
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
          {primary?.detectedKind === "curseforge_pack" && (
            <p className="text-[13px] text-amber-300">{t.import.cursePackWarning}</p>
          )}
          {/* Inspected files & exact archive contents */}
          <div className="rounded-[12px] bg-[#141415] border border-[rgba(237,237,237,0.08)] p-4 flex flex-col gap-3">
            {files.map((f) => (
              <div key={f.path} className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[14px] font-medium text-[#ededed] truncate">
                      {f.fileName}
                    </div>
                    <div className="font-mono-num text-[11px] text-[#85858b] flex items-center gap-2 flex-wrap mt-0.5">
                      <span className="text-[#4cc38a]">{kindBadge(f.detectedKind)}</span>
                      <span>·</span>
                      <span>{formatBytes(f.sizeBytes)}</span>
                      {f.modCount > 0 && (
                        <>
                          <span>·</span>
                          <span>
                            {f.modCount} {t.instances.modsCount.toLowerCase()}
                          </span>
                        </>
                      )}
                      {f.configCount > 0 && (
                        <>
                          <span>·</span>
                          <span>
                            {f.configCount} {t.import.configsShort}
                          </span>
                        </>
                      )}
                      {f.hasOptions && (
                        <>
                          <span>·</span>
                          <span>options.txt</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {f.sampleEntries.length > 0 && (
                  <div className="pt-2 border-t border-[rgba(237,237,237,0.06)] flex flex-col gap-1">
                    <div className="text-[11px] text-[#85858b]">
                      {t.import.contentsPreview} ({f.totalEntries})
                    </div>
                    <div className="max-h-[120px] overflow-y-auto flex flex-col gap-0.5 pr-1">
                      {f.sampleEntries.map((entry, idx) => (
                        <div
                          key={idx}
                          className="font-mono-num text-[11.5px] text-[#a1a1a6] truncate flex items-center gap-2"
                        >
                          <Package size={11} strokeWidth={1.5} className="text-[#626269] shrink-0" />
                          <span className="truncate">{entry}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Mode Switcher: Create new instance vs Add into existing instance */}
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
            <div className="flex flex-col gap-3.5 animate-slate-enter">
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

              {primary?.detectedKind !== "modrinth_pack" && (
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
                          disabled={loadingLoader || loaderVersions.length === 0}
                          placeholder={
                            loadingLoader ? t.common.loading : t.instances.autoJava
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
                            <span className="truncate">{loaderDisplayName(ldr)}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-3.5 animate-slate-enter">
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

              {primary?.detectedKind !== "folder_modpack" && (
                <div className="flex flex-col gap-1.5">
                  <label className="text-[12px] text-[#a1a1a6]">
                    {t.instances.installedContent}
                  </label>
                  <SlateSegmented<ContentKind>
                    fullWidth
                    value={contentKind}
                    onChange={setContentKind}
                    options={[
                      { value: "mod", label: t.instances.contentMods },
                      { value: "resourcepack", label: t.instances.contentPacks },
                      { value: "shader", label: t.instances.contentShaders },
                    ]}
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
              importing || (mode === "into_instance" && !targetInstanceId)
            }
            onClick={handleConfirm}
            className="h-9 px-4 rounded-[8px] bg-[#ededed] hover:bg-white disabled:opacity-45 text-[#141415] text-[13px] font-medium flex items-center gap-2 t-fast active:scale-[0.97] cursor-pointer"
          >
            {importing && <SlateSpinner size={13} className="text-[#141415]" />}
            <span>
              {mode === "new_instance"
                ? t.import.modeNewInstance
                : t.import.confirmImport}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
