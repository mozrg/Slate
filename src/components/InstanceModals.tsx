import React, { useEffect, useMemo, useState } from "react";
import { Image as ImageIcon, RotateCcw, Trash2, X } from "lucide-react";
import { api } from "../api";
import type {
  Instance,
  JavaRuntime,
  LoaderVersionOption,
  MinecraftVersionSummary,
  ModLoader,
} from "../types";
import type { LocaleStrings } from "../i18n";
import { loaderDisplayName, loaderDotColor } from "../utils/format";
import {
  SlateCheckbox,
  SlateNumberStepper,
  SlateSelect,
  SlateSlider,
  SlateSpinner,
} from "./SlateUI";

const LOADERS: ModLoader[] = ["vanilla", "fabric", "neoforge", "forge", "quilt"];

const DOWNLOADABLE_JAVA = [8, 11, 17, 21, 25];

const ACCENT_SWATCHES = [
  "#4cc38a",
  "#d98a5b",
  "#c8a962",
  "#63b3b8",
  "#7c8cf8",
  "#d96b70",
  "#85858b",
];

function AccentPalette({ loader, value, onChange, label, automatic }: {
  loader: ModLoader;
  value: string | null;
  onChange: (color: string | null) => void;
  label: string;
  automatic: string;
}) {
  return (
    <div role="group" aria-label={label} className="flex items-center gap-1.5 h-9">
      {[null, ...ACCENT_SWATCHES].map((color) => (
        <button
          key={color ?? "auto"}
          type="button"
          className="accent-swatch"
          aria-pressed={value === color}
          aria-label={color ?? automatic}
          title={color ?? automatic}
          onClick={() => onChange(color)}
          style={{ backgroundColor: color ?? loaderDotColor(loader) }}
        />
      ))}
    </div>
  );
}

interface CreateInstanceModalProps {
  t: LocaleStrings;
  defaultMemoryMb: number;
  maxMemoryMb: number;
  onClose: () => void;
  onCreated: (instance: Instance) => void;
}

export const CreateInstanceModal: React.FC<CreateInstanceModalProps> = ({
  t,
  defaultMemoryMb,
  maxMemoryMb,
  onClose,
  onCreated,
}) => {
  const [name, setName] = useState("");
  const [includeSnapshots, setIncludeSnapshots] = useState(false);
  const [versions, setVersions] = useState<MinecraftVersionSummary[]>([]);
  const [mcVersion, setMcVersion] = useState("1.21.4");
  const [loader, setLoader] = useState<ModLoader>("fabric");
  const [loaderVersions, setLoaderVersions] = useState<LoaderVersionOption[]>(
    []
  );
  const [loaderVersion, setLoaderVersion] = useState<string>("");
  const [loadingLoaderVers, setLoadingLoaderVers] = useState(false);
  const [memoryMb, setMemoryMb] = useState(defaultMemoryMb);
  const [accentColor, setAccentColor] = useState<string | null>(null);
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    api.listMinecraftVersions(true)
      .then((list) => { if (!cancelled) setVersions(list); })
      .catch((e) => { if (!cancelled) setError(String(e)); });
    return () => { cancelled = true; };
  }, []);

  const visibleVersions = useMemo(
    () => includeSnapshots ? versions : versions.filter((v) => v.versionType === "release"),
    [versions, includeSnapshots]
  );

  useEffect(() => {
    if (visibleVersions.length && !visibleVersions.some((v) => v.id === mcVersion)) {
      setMcVersion(visibleVersions[0].id);
    }
  }, [visibleVersions, mcVersion]);

  useEffect(() => {
    if (loader === "vanilla") {
      setLoaderVersions([]);
      setLoaderVersion("");
      return;
    }
    let cancelled = false;
    setLoadingLoaderVers(true);
    api
      .listLoaderVersions(loader, mcVersion)
      .then((list) => {
        if (cancelled) return;
        setLoaderVersions(list);
        const preferred = list.find((v) => v.stable) ?? list[0];
        setLoaderVersion(preferred?.version ?? "");
      })
      .catch(() => {
        if (!cancelled) {
          setLoaderVersions([]);
          setLoaderVersion("");
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingLoaderVers(false);
      });
    return () => {
      cancelled = true;
    };
  }, [loader, mcVersion]);

  const versionOptions = useMemo(
    () =>
      visibleVersions.map((v) => ({
        value: v.id,
        label: v.id,
        meta: v.versionType !== "release" ? v.versionType : undefined,
      })),
    [visibleVersions]
  );

  const loaderVersionOptions = useMemo(
    () =>
      loaderVersions.map((lv) => ({
        value: lv.version,
        label: lv.version,
        meta: lv.stable ? t.common.stable : undefined,
      })),
    [loaderVersions, t.common.stable]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const finalName =
      name.trim() || `${loaderDisplayName(loader)} ${mcVersion}`;
    setSubmitting(true);
    setError(null);
    try {
      const created = await api.createInstance({
        name: finalName,
        mcVersion,
        loader,
        loaderVersion: loader === "vanilla" ? null : loaderVersion || null,
        memoryMb,
        accentColor,
        notes: notes.trim(),
      });
      onCreated(created);
    } catch (err) {
      setError(String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const sliderMax = Math.min(
    16384,
    Math.max(4096, Math.floor((maxMemoryMb * 0.75) / 512) * 512)
  );

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-6 animate-backdrop-in"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-[540px] max-h-[88vh] rounded-[16px] bg-[#19191b] border border-[rgba(237,237,237,0.12)] p-6 flex flex-col gap-5 animate-modal-in shadow-[0_24px_64px_rgba(0,0,0,0.6)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between shrink-0">
          <h2 className="text-[18px] font-medium text-[#ededed]">
            {t.instances.createModalTitle}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-[8px] hover:bg-[#232325] flex items-center justify-center text-[#85858b] hover:text-[#ededed] t-fast cursor-pointer"
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex flex-col gap-4 min-h-0 overflow-y-auto -m-2 p-2 instance-form"
        >
          {/* Name */}
          <div className="flex flex-col gap-1.5">
            <label className="text-[12px] text-[#a1a1a6]">
              {t.instances.nameLabel}
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t.instances.namePlaceholder}
              autoFocus
              className="h-9 px-3 rounded-[8px] bg-[#141415] border border-[rgba(237,237,237,0.1)] focus:border-[rgba(237,237,237,0.22)] text-[14px] text-[#ededed] placeholder:text-[#85858b] t-fast"
            />
          </div>

          {/* Minecraft Version */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <label className="text-[12px] text-[#a1a1a6]">
                {t.instances.mcVersionLabel}
              </label>
              <SlateCheckbox
                checked={includeSnapshots}
                onChange={setIncludeSnapshots}
                label={t.instances.includeSnapshots}
              />
            </div>
            <SlateSelect
              value={mcVersion}
              options={versionOptions}
              onChange={setMcVersion}
              searchable
              searchPlaceholder={t.common.search}
              mono
            />
          </div>

          {/* Mod Loader */}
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

          {/* Loader Version */}
          {loader !== "vanilla" && (
            <div className="flex flex-col gap-1.5 animate-slate-enter">
              <div className="flex items-center justify-between">
                <label className="text-[12px] text-[#a1a1a6]">
                  {t.instances.loaderVersionLabel}
                </label>
                {loadingLoaderVers && <SlateSpinner size={12} />}
              </div>
              <SlateSelect
                value={loaderVersion}
                options={loaderVersionOptions}
                onChange={setLoaderVersion}
                disabled={loadingLoaderVers || loaderVersions.length === 0}
                placeholder={
                  loadingLoaderVers ? t.common.loading : t.common.noResults
                }
                mono
              />
            </div>
          )}

          {/* Custom Memory Slider */}
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-[12px]">
              <span className="text-[#a1a1a6]">{t.instances.memoryLabel}</span>
              <span className="font-mono-num text-[#ededed]">
                {memoryMb} {t.common.mb}
              </span>
            </div>
            <SlateSlider
              min={1024}
              max={sliderMax}
              step={512}
              value={memoryMb}
              onChange={setMemoryMb}
            />
          </div>

          {/* Accent color + short note */}
          <div className="grid grid-cols-1 sm:grid-cols-[auto_1fr] gap-4 items-end">
            <div className="flex flex-col gap-1.5">
              <label className="text-[12px] text-[#a1a1a6]">
                {t.instances.accentColorLabel}
              </label>
              <AccentPalette
                loader={loader}
                value={accentColor}
                onChange={setAccentColor}
                label={t.instances.accentColorLabel}
                automatic={t.instances.autoJava}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-[12px] text-[#a1a1a6]">
                {t.instances.notesLabel}
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t.instances.notesPlaceholder}
                className="h-9 px-3 rounded-[8px] bg-[#141415] border border-[rgba(237,237,237,0.1)] focus:border-[rgba(237,237,237,0.22)] text-[13px] text-[#ededed] placeholder:text-[#626269] t-fast"
              />
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-[8px] bg-[#e5484d]/10 border border-[#e5484d]/25 text-[12px] text-[#e5484d]">
              {error}
            </div>
          )}

          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-[8px] bg-transparent hover:bg-[#232325] text-[13px] text-[#a1a1a6] hover:text-[#ededed] t-fast cursor-pointer"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              disabled={submitting || (loader !== "vanilla" && !loaderVersion)}
              className="h-9 px-4 rounded-[8px] bg-[#ededed] hover:bg-white disabled:opacity-50 text-[#141415] text-[13px] font-medium flex items-center gap-2 t-fast active:scale-[0.97] cursor-pointer"
            >
              {submitting && (
                <SlateSpinner size={13} className="text-[#141415]" />
              )}
              <span>{t.common.create}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface EditInstanceModalProps {
  t: LocaleStrings;
  instance: Instance;
  javaRuntimes: JavaRuntime[];
  onRefreshJava: () => Promise<void>;
  maxMemoryMb: number;
  onClose: () => void;
  onSaved: (instance: Instance) => void;
  onIconChanged: () => void;
  onDeleted: (instanceId: string) => void;
}

export const EditInstanceModal: React.FC<EditInstanceModalProps> = ({
  t,
  instance,
  javaRuntimes,
  onRefreshJava,
  maxMemoryMb,
  onClose,
  onSaved,
  onIconChanged,
  onDeleted,
}) => {
  const [name, setName] = useState(instance.name);
  const [memoryMb, setMemoryMb] = useState(instance.memoryMb);
  const [javaPath, setJavaPath] = useState(instance.javaPath ?? "");
  const [jvmArgs, setJvmArgs] = useState(instance.jvmArgs);
  const [width, setWidth] = useState(instance.windowWidth || 1280);
  const [height, setHeight] = useState(instance.windowHeight || 720);
  const [accentColor, setAccentColor] = useState<string | null>(
    instance.accentColor ?? null
  );
  const [notes, setNotes] = useState(instance.notes ?? "");
  const [iconDataUrl, setIconDataUrl] = useState<string | null>(
    instance.iconDataUrl ?? null
  );
  const [iconBusy, setIconBusy] = useState(false);

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const sliderMax = Math.min(
    16384,
    Math.max(4096, Math.floor((maxMemoryMb * 0.75) / 512) * 512)
  );

  const javaOptions = useMemo(
    () => [
      { value: "", label: t.instances.autoJava },
      ...javaRuntimes.map((rt) => ({
        value: rt.path,
        label: `Java ${rt.majorVersion} (${rt.version})`,
        meta: rt.vendor,
      })),
      ...DOWNLOADABLE_JAVA.filter(
        (major) => !javaRuntimes.some((rt) => rt.majorVersion === major)
      ).map((major) => ({
        value: `download:${major}`,
        label: `Java ${major}`,
        meta: t.instances.downloadJava,
      })),
    ],
    [javaRuntimes, t.instances.autoJava, t.instances.downloadJava]
  );

  const [downloadingJava, setDownloadingJava] = useState<number | null>(null);

  const handleJavaChange = async (value: string) => {
    if (!value.startsWith("download:")) {
      setJavaPath(value);
      return;
    }
    const major = Number(value.slice("download:".length));
    setDownloadingJava(major);
    setError(null);
    try {
      const runtime = await api.downloadJavaRuntime(major);
      await onRefreshJava();
      setJavaPath(runtime.path);
    } catch (err) {
      setError(String(err));
    } finally {
      setDownloadingJava(null);
    }
  };

  const handleChooseIcon = async () => {
    setError(null);
    try {
      const path = await api.pickImageFile();
      if (!path) return;
      setIconBusy(true);
      const updated = await api.setInstanceIcon(instance.id, path);
      setIconDataUrl(updated.iconDataUrl);
      onIconChanged();
    } catch (err) {
      setError(String(err));
    } finally {
      setIconBusy(false);
    }
  };

  const handleResetIcon = async () => {
    setError(null);
    setIconBusy(true);
    try {
      const updated = await api.setInstanceIcon(instance.id, null);
      setIconDataUrl(updated.iconDataUrl);
      onIconChanged();
    } catch (err) {
      setError(String(err));
    } finally {
      setIconBusy(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const updated = await api.updateInstance({
        id: instance.id,
        name,
        memoryMb,
        javaPath: javaPath || null,
        jvmArgs,
        windowWidth: width,
        windowHeight: height,
        accentColor,
        notes: notes.trim(),
      });
      onSaved(updated);
    } catch (err) {
      setError(String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    try {
      await api.deleteInstance(instance.id);
      onDeleted(instance.id);
    } catch (err) {
      setError(String(err));
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-6 animate-backdrop-in"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-[560px] max-h-[88vh] rounded-[16px] bg-[#19191b] border border-[rgba(237,237,237,0.12)] p-6 flex flex-col gap-5 animate-modal-in shadow-[0_24px_64px_rgba(0,0,0,0.6)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-[18px] font-medium text-[#ededed]">
              {t.instances.editModalTitle}
            </h2>
            <p className="font-mono-num text-[12px] text-[#85858b] mt-0.5">
              {instance.mcVersion} · {loaderDisplayName(instance.loader)}
              {instance.loaderVersion ? ` ${instance.loaderVersion}` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-[8px] hover:bg-[#232325] flex items-center justify-center text-[#85858b] hover:text-[#ededed] t-fast cursor-pointer"
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>

        <form
          onSubmit={handleSave}
          className="flex flex-col gap-4 min-h-0 overflow-y-auto -m-2 p-2 instance-form"
        >
          {/* Icon + Name row */}
          <div className="flex items-end gap-3">
            <div className="flex flex-col gap-1.5">
              <label className="text-[12px] text-[#a1a1a6]">
                {t.instances.iconLabel}
              </label>
              <div className="flex items-center gap-2">
                {iconDataUrl ? (
                  <img
                    src={iconDataUrl}
                    alt=""
                    className="w-9 h-9 rounded-[8px] object-cover border border-[rgba(237,237,237,0.12)] bg-[#141415]"
                  />
                ) : (
                  <div className="w-9 h-9 rounded-[8px] bg-[#141415] border border-[rgba(237,237,237,0.1)] flex items-center justify-center text-[#85858b]">
                    <ImageIcon size={15} strokeWidth={1.5} />
                  </div>
                )}
                <button
                  type="button"
                  disabled={iconBusy}
                  onClick={handleChooseIcon}
                  className="h-9 px-2.5 rounded-[8px] bg-[#232325] hover:bg-[#2a2a2d] border border-[rgba(237,237,237,0.08)] text-[12px] text-[#ededed] t-fast cursor-pointer"
                >
                  {iconBusy ? (
                    <SlateSpinner size={12} />
                  ) : (
                    t.instances.chooseIcon
                  )}
                </button>
                {iconDataUrl && (
                  <button
                    type="button"
                    disabled={iconBusy}
                    onClick={handleResetIcon}
                    title={t.instances.resetIcon}
                    className="w-9 h-9 rounded-[8px] hover:bg-[#232325] flex items-center justify-center text-[#85858b] hover:text-[#ededed] t-fast cursor-pointer"
                  >
                    <RotateCcw size={14} strokeWidth={1.5} />
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 flex flex-col gap-1.5">
              <label className="text-[12px] text-[#a1a1a6]">
                {t.instances.nameLabel}
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="h-9 px-3 rounded-[8px] bg-[#141415] border border-[rgba(237,237,237,0.1)] focus:border-[rgba(237,237,237,0.22)] text-[14px] text-[#ededed] t-fast"
              />
            </div>
          </div>

          {/* Accent color + Notes */}
          <div className="grid grid-cols-1 sm:grid-cols-[auto_1fr] gap-4 items-end">
            <div className="flex flex-col gap-1.5">
              <label className="text-[12px] text-[#a1a1a6]">
                {t.instances.accentColorLabel}
              </label>
              <AccentPalette
                loader={instance.loader}
                value={accentColor}
                onChange={setAccentColor}
                label={t.instances.accentColorLabel}
                automatic={t.instances.autoJava}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-[12px] text-[#a1a1a6]">
                {t.instances.notesLabel}
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t.instances.notesPlaceholder}
                className="h-9 px-3 rounded-[8px] bg-[#141415] border border-[rgba(237,237,237,0.1)] focus:border-[rgba(237,237,237,0.22)] text-[13px] text-[#ededed] placeholder:text-[#626269] t-fast"
              />
            </div>
          </div>

          {/* Memory */}
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-[12px]">
              <span className="text-[#a1a1a6]">{t.instances.memoryLabel}</span>
              <span className="font-mono-num text-[#ededed]">
                {memoryMb} {t.common.mb}
              </span>
            </div>
            <SlateSlider
              min={1024}
              max={sliderMax}
              step={512}
              value={memoryMb}
              onChange={setMemoryMb}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-[12px] text-[#a1a1a6]">
              {t.instances.customJavaLabel}
            </label>
            <SlateSelect
              value={javaPath}
              options={javaOptions}
              onChange={handleJavaChange}
              disabled={downloadingJava !== null}
              mono
            />
            {downloadingJava !== null && (
              <div className="flex items-center gap-1.5 text-[11px] text-[#85858b]">
                <SlateSpinner size={12} />
                <span>{t.instances.downloadJava}: Java {downloadingJava}</span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label className="text-[12px] text-[#a1a1a6]">
                {t.instances.resolutionLabel} (W)
              </label>
              <SlateNumberStepper
                value={width}
                min={640}
                max={3840}
                step={80}
                onChange={setWidth}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-[12px] text-[#a1a1a6]">
                {t.instances.resolutionLabel} (H)
              </label>
              <SlateNumberStepper
                value={height}
                min={480}
                max={2160}
                step={60}
                onChange={setHeight}
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-[12px] text-[#a1a1a6]">
              {t.instances.jvmArgsLabel}
            </label>
            <textarea
              rows={2}
              value={jvmArgs}
              onChange={(e) => setJvmArgs(e.target.value)}
              className="p-2.5 rounded-[8px] bg-[#141415] border border-[rgba(237,237,237,0.1)] focus:border-[rgba(237,237,237,0.22)] font-mono-num text-[12px] text-[#ededed] resize-none t-fast"
            />
          </div>

          {error && (
            <div className="p-3 rounded-[8px] bg-[#e5484d]/10 border border-[#e5484d]/25 text-[12px] text-[#e5484d]">
              {error}
            </div>
          )}

          <div className="pt-2 flex items-center justify-between gap-2 border-t border-[rgba(237,237,237,0.08)]">
            {confirmDelete ? (
              <div className="flex items-center gap-2 animate-slate-enter">
                <button
                  type="button"
                  onClick={handleDelete}
                  className="h-9 px-3 rounded-[8px] bg-[#e5484d] text-white text-[12px] font-medium cursor-pointer active:scale-[0.97] t-fast"
                >
                  {t.common.delete}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="h-9 px-2 text-[12px] text-[#85858b] hover:text-[#ededed] cursor-pointer"
                >
                  {t.common.cancel}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="h-9 px-3 rounded-[8px] hover:bg-[#e5484d]/15 text-[13px] text-[#e5484d] flex items-center gap-1.5 t-fast cursor-pointer"
              >
                <Trash2 size={14} strokeWidth={1.5} />
                <span>{t.common.delete}</span>
              </button>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="h-9 px-4 rounded-[8px] hover:bg-[#232325] text-[13px] text-[#a1a1a6] hover:text-[#ededed] t-fast cursor-pointer"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                disabled={saving || downloadingJava !== null}
                className="h-9 px-4 rounded-[8px] bg-[#ededed] hover:bg-white text-[#141415] text-[13px] font-medium flex items-center gap-2 t-fast active:scale-[0.97] cursor-pointer"
              >
                {saving && (
                  <SlateSpinner size={13} className="text-[#141415]" />
                )}
                <span>{t.common.save}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
