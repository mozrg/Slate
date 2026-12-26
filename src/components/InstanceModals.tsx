import React, { useEffect, useMemo, useState } from "react";
import { X, Trash2 } from "lucide-react";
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
  const [loaderVersions, setLoaderVersions] = useState<LoaderVersionOption[]>([]);
  const [loaderVersion, setLoaderVersion] = useState<string>("");
  const [loadingLoaderVers, setLoadingLoaderVers] = useState(false);
  const [memoryMb, setMemoryMb] = useState(defaultMemoryMb);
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
    api
      .listMinecraftVersions(includeSnapshots)
      .then((list) => {
        setVersions(list);
        if (list.length > 0 && !list.some((v) => v.id === mcVersion)) {
          setMcVersion(list[0].id);
        }
      })
      .catch((e) => setError(String(e)));
  }, [includeSnapshots]);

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
      versions.map((v) => ({
        value: v.id,
        label: v.id,
        meta: v.versionType !== "release" ? v.versionType : undefined,
      })),
    [versions]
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
        className="w-full max-w-[520px] rounded-[16px] bg-[#19191b] border border-[rgba(237,237,237,0.12)] p-6 flex flex-col gap-5 animate-modal-in shadow-[0_24px_64px_rgba(0,0,0,0.6)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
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

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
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

          {/* Minecraft Version (searchable custom dropdown + custom checkbox) */}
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
              {submitting && <SlateSpinner size={13} className="text-[#141415]" />}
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
  maxMemoryMb: number;
  onClose: () => void;
  onSaved: (instance: Instance) => void;
  onDeleted: (instanceId: string) => void;
}

export const EditInstanceModal: React.FC<EditInstanceModalProps> = ({
  t,
  instance,
  javaRuntimes,
  maxMemoryMb,
  onClose,
  onSaved,
  onDeleted,
}) => {
  const [name, setName] = useState(instance.name);
  const [memoryMb, setMemoryMb] = useState(instance.memoryMb);
  const [javaPath, setJavaPath] = useState(instance.javaPath ?? "");
  const [jvmArgs, setJvmArgs] = useState(instance.jvmArgs);
  const [width, setWidth] = useState(instance.windowWidth || 1280);
  const [height, setHeight] = useState(instance.windowHeight || 720);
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
    ],
    [javaRuntimes, t.instances.autoJava]
  );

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
        className="w-full max-w-[540px] rounded-[16px] bg-[#19191b] border border-[rgba(237,237,237,0.12)] p-6 flex flex-col gap-5 animate-modal-in shadow-[0_24px_64px_rgba(0,0,0,0.6)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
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

        <form onSubmit={handleSave} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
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
              onChange={setJavaPath}
              mono
            />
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
                disabled={saving}
                className="h-9 px-4 rounded-[8px] bg-[#ededed] hover:bg-white text-[#141415] text-[13px] font-medium flex items-center gap-2 t-fast active:scale-[0.97] cursor-pointer"
              >
                {saving && <SlateSpinner size={13} className="text-[#141415]" />}
                <span>{t.common.save}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
