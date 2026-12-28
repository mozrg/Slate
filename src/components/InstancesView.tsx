import { useText } from "../translate";
import { CompareDialog, usePageSettings } from "./InstanceExtras";
import { SlateDialog, askConfirm } from "./Dialog";
import { LibraryLayout } from "./LibraryLayout";
import { DependencyTree } from "./DependencyTree";
import "./instances.css";
import { listen } from "@tauri-apps/api/event";
import { isTauri } from "../api";
import { proxyRoom, invitations } from "../rooms";
import { menu, Skeleton, useSession, useScroll } from "./WorkspaceUI";
import { FileName, FileSearch, ModList } from "./ModList";
import { Cover, InstalledIcon } from "./Cover";
import { ArrowLeft } from "lucide-react";
import { InstanceLibrary, Landscape } from "./InstanceLibrary";
import type { InstanceTab } from "./InstanceTools";
import { Minimize2 } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { ExportDialog, instanceTab, InstanceTools } from "./InstanceTools";
import React, { useRef, useState } from "react";
import {
  Compass,
  ChevronDown,
  FolderOpen,
  Ellipsis,
  Eye,
  Link2,
  Package,
  Play,
  Plus,
  Settings2,
  Square,
  Upload,
} from "lucide-react";
import { api } from "../api";
import type {
  ContentKind,
  DownloadProgressEvent,
  InstalledMod,
  Instance,
  JavaRuntime,
  PublicAccount,
} from "../types";
import type { LocaleStrings } from "../i18n";
import { InstanceDiorama, PlayerHead } from "./SlateVisuals";
import { ViewSwitch, SlateSegmented, SlateSelect, SlateSpinner, SlateSwitch } from "./SlateUI";
import { formatBytes, formatPlaytime, formatSpeed, loaderDisplayName, loaderDotColor } from "../utils/format";

export interface InstancesViewProps {
  detailId: string | null;
  onBack: () => void;
  onReorder: (ids: string[]) => void;
  t: LocaleStrings;
  lang: string;
  instances: Instance[];
  activeInstance: Instance | null;
  activeAccount: PublicAccount | null;
  javaRuntimes: JavaRuntime[];
  preparingId: string | null;
  activeDownload: DownloadProgressEvent | null;
  onSelectInstance: (id: string) => void;
  onLaunch: (instance: Instance, server?: string, mode?: string) => void;
  onStop: (instanceId: string) => void;
  onOpenCreate: () => void;
  onOpenUrlImport: () => void;
  onImportFile: () => void;
  onOpenEdit: (instance: Instance) => void;
  onDuplicate: (instance: Instance) => void;
  onDelete: (instance: Instance) => void;
  onOpenBrowse: () => void;
  onModsChanged: () => void;
}

export function InstancesView(props: InstancesViewProps) {
  const tr = useText();
  const {
    activeInstance,
    detailId,
    t,
    instances,
    onImportFile,
    onOpenCreate,
    onOpenUrlImport,
    onOpenBrowse,
  } = props;
  const [mode, setMode] = useState<"grid" | "list">(() =>
    localStorage.getItem("slate.library.view") === "list" ? "list" : "grid",
  );
  const detail = activeInstance && activeInstance.id === detailId;
  const page = useScroll("library:" + mode, !detail);
  if (detail) return <InstanceDetail key={activeInstance.id} {...props} activeInstance={activeInstance} />;
  return (
    <div ref={page} className="instance-page h-full overflow-y-auto px-7 py-6 animate-page-enter">
      <div className="max-w-[1360px] mx-auto flex flex-col gap-5">
        {/* Page header */}
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <h1 className="text-[28px] leading-[1.15] font-medium text-[#ededed] tracking-[-0.015em]">
            {t.instances.title}
          </h1>
          <div className="flex items-center gap-2">
            {activeInstance && (
              <button
                className="h-9 px-3 rounded-[8px] bg-[#19191b] hover:bg-[#232325] border border-white/10 text-[13px] text-[#a1a1a6] hover:text-white flex items-center gap-2 cursor-pointer"
                onClick={() => window.dispatchEvent(new Event("mini"))}
              >
                <Minimize2 size={14} />
                {tr("Мини")}
              </button>
            )}
            <button
              type="button"
              onClick={onImportFile}
              className="h-9 px-3 rounded-[8px] bg-[#19191b] hover:bg-[#232325] border border-[rgba(237,237,237,0.08)] text-[13px] text-[#a1a1a6] hover:text-[#ededed] flex items-center gap-2 t-fast active:scale-[0.98] cursor-pointer"
            >
              <Upload size={14} strokeWidth={1.5} />
              <span>{t.instances.importFile}</span>
            </button>
            <button
              type="button"
              onClick={onOpenCreate}
              className="h-9 px-3.5 rounded-[8px] library-add border border-[rgba(237,237,237,0.1)]  text-[13px] font-medium text-[#ededed] flex items-center gap-2 t-fast active:scale-[0.98] cursor-pointer"
            >
              <Plus size={15} strokeWidth={1.5} />
              <span>{t.instances.newInstance}</span>
            </button>
          </div>
        </div>

        {instances.length === 0 ? (
          <div className="rounded-[16px] bg-[#19191b] border border-[rgba(237,237,237,0.08)] p-10 flex items-center justify-between gap-8 animate-slate-enter">
            <div className="max-w-[460px] flex flex-col gap-3">
              <h2 className="text-[20px] font-medium text-[#ededed]">{t.instances.noInstancesTitle}</h2>
              <p className="text-[14px] text-[#a1a1a6] leading-6">{t.instances.noInstancesHint}</p>
              <div className="pt-2 flex items-center gap-2.5 flex-wrap">
                <button
                  type="button"
                  onClick={onOpenCreate}
                  className="h-10 px-4 rounded-[8px] bg-[#ededed] hover:bg-white text-[#141415] text-[14px] font-medium flex items-center gap-2 t-fast active:scale-[0.98] cursor-pointer"
                >
                  <Plus size={16} strokeWidth={1.75} />
                  <span>{t.instances.newInstance}</span>
                </button>
                <button
                  type="button"
                  onClick={onImportFile}
                  className="h-10 px-4 rounded-[8px] bg-[#232325] hover:bg-[#2a2a2d] border border-[rgba(237,237,237,0.1)] text-[#ededed] text-[14px] flex items-center gap-2 t-fast active:scale-[0.98] cursor-pointer"
                >
                  <Upload size={15} strokeWidth={1.5} />
                  <span>{t.instances.importFile}</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenBrowse}
                  className="h-10 px-4 rounded-[8px] bg-transparent hover:bg-[#232325] border border-[rgba(237,237,237,0.08)] text-[#a1a1a6] hover:text-[#ededed] text-[14px] flex items-center gap-2 t-fast cursor-pointer"
                >
                  <Compass size={16} strokeWidth={1.5} />
                  <span>{t.instances.browseModsForInstance}</span>
                </button>
              </div>
            </div>
            <InstanceDiorama loader="fabric" isRunning={false} />
          </div>
        ) : (
          <>
            <div className="flex flex-wrap gap-3 items-center justify-between text-[13px] text-[var(--text-secondary)]">
              <div className="flex items-center gap-2 min-w-0">
                <span className="truncate">{t.import.dropHintInline}</span>
                <button
                  onClick={onOpenUrlImport}
                  className="flex gap-1.5 items-center shrink-0 text-[var(--accent)] hover:underline"
                >
                  <Link2 size={14} />
                  {t.import.addByUrl}
                </button>
              </div>
              <LibraryLayout instances={instances} open={props.onSelectInstance}>
              <ViewSwitch label={tr("Вид библиотеки")} mode={mode} onChange={(id) => {
                localStorage.setItem("slate.library.view", id);
                setMode(id);
              }} />
              </LibraryLayout>
            </div>
            <InstanceLibrary key={mode} mode={mode} {...props} />
          </>
        )}
      </div>
    </div>
  );
}
function InstanceDetail({
  activeInstance,
  instances,
  activeAccount,
  t,
  lang,
  javaRuntimes,
  preparingId,
  activeDownload,
  onLaunch,
  onStop,
  onOpenEdit,
  onOpenBrowse,
  onModsChanged,
  onImportFile,
  onBack,
  onOpenUrlImport,
}: InstancesViewProps & { activeInstance: Instance }) {
  const tr = useText();
  const [savedTab, setTab] = useSession<InstanceTab>("instance.tab:" + activeInstance.id, "content");
  const tab = instanceTab(savedTab);
  const [last, setLast] = useState<{ name: string; server: string | null } | null>(null);
  React.useEffect(() => {
    let current = true;
    setLast(null);
    if (!activeInstance.isRunning && isTauri()) {
      invoke<typeof last>("last_destination", { instanceId: activeInstance.id })
        .then(value => {
          if (!current) return;
          const key = proxyRoom(value?.server);
          const room = key && invitations().find(i => i.key === key);
          setLast(key && value ? (room ? { ...value, name: room.name } : null) : value);
        }).catch(() => {});
    }
    return () => { current = false; };
  }, [activeInstance.id, activeInstance.isRunning, activeInstance.mcVersion]);
  const [exporting, setExporting] = useState(false);
  const [preview, setPreview] = useState<{ title: string; url: string } | null>(null);
  async function showShader(item: InstalledMod) {
    const request = generation.current;
    try {
      let url = await invoke<string | null>("maintenance", {
        instanceId: activeInstance?.id,
        action: "shader",
        name: item.fileName,
      });
      if (!url && item.source === "modrinth" && item.projectId) {
        const res = await fetch("https://api.modrinth.com/v2/project/" + encodeURIComponent(item.projectId));
        if (res.ok) url = (await res.json()).gallery?.[0]?.url;
      }
      if (request === generation.current) setPreview({ title: item.name, url: url || item.iconUrl || "" });
    } catch (e) {
      if (request === generation.current) setFileError(String(e));
    }
  }
  const [revision, refreshFiles] = useState(0);
  const [contentKind, setContentKind] = useSession<ContentKind>("contentKind:" + activeInstance.id, "mod");
  const cache = useRef(new Map<string, { items: InstalledMod[]; count: number; at: number }>());
  const cacheKey = activeInstance?.id + ":" + contentKind;
  const [, redraw] = useState(0);
  const [treeFor, setTreeFor] = useState("");
  const [comparing, setComparing] = useState("");
  const layout = usePageSettings();
  const contentItems = cache.current.get(cacheKey)?.items ?? [];
  const [fileSearch, setFileSearch] = useState("");
  const [loadingContent, setLoadingContent] = useState(true);

  const [busyFiles, setBusyFiles] = useState(new Map<string, boolean>());
  const [fileError, setFileError] = useState("");
  const generation = useRef(0);

  const page = useScroll("instances:" + activeInstance.id + ":" + tab, tab !== "content" || !loadingContent);
  React.useLayoutEffect(() => {
    const current = ++generation.current;
    setPreview(null);
    setBusyFiles(new Map());
    setFileError("");
    if (tab !== "content") return;
    const saved = cache.current.get(cacheKey);
    setLoadingContent(!saved);
    if (saved && saved.count === activeInstance.modCount && Date.now() - saved.at < 30000) return;
    api
      .listInstalledContent(activeInstance.id, contentKind)
      .then((items) => {
        if (current !== generation.current) return;
        const prior = new Map(saved?.items.map((m) => [m.fileName, m]));
        items = items
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((m) => {
            const old = prior.get(m.fileName);
            return old && JSON.stringify(m) === JSON.stringify(old) ? old : m;
          });
        cache.current.set(cacheKey, { items, count: activeInstance.modCount, at: Date.now() });
        redraw((v) => v + 1);
      })
      .catch((e) => {
        if (current === generation.current) setFileError(String(e));
      })
      .finally(() => {
        if (current === generation.current) setLoadingContent(false);
      });
    return () => {
      generation.current++;
    };
  }, [cacheKey, activeInstance?.modCount, revision, tab]);
  const [undoNote, setUndoNote] = useState("");
  React.useEffect(() => {
    const undo = async (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.code !== "KeyZ" || e.repeat) return;
      if (tab !== "content" || activeInstance.isRunning) return;
      if (e.target instanceof Element && e.target.closest("input, textarea, select, [contenteditable=true], [role=dialog]")) return;
      e.preventDefault();
      try {
        const done = await invoke<boolean>("maintenance", { instanceId: activeInstance.id, action: "undo" });
        setUndoNote(done ? tr("Изменение модов отменено") : tr("Отменять нечего"));
        const saved = cache.current.get(activeInstance.id + ":mod");
        if (saved) saved.at = 0;
        refreshFiles((v) => v + 1);
        onModsChanged();
      } catch (err) {
        setUndoNote(String(err));
      }
      setTimeout(() => setUndoNote(""), 3000);
    };
    window.addEventListener("keydown", undo);
    return () => window.removeEventListener("keydown", undo);
  }, [activeInstance?.id, activeInstance?.isRunning, tab, onModsChanged]);
  React.useEffect(() => {
    if (tab !== "content" || !isTauri() || !activeInstance || contentKind !== "mod") return;
    const id = activeInstance.id;
    let disposed = false;
    const off = listen<{ id: string; names: string[] | null; items: InstalledMod[] }>(
      "mod-delta",
      ({ payload }) => {
        const saved = cache.current.get(cacheKey);
        if (disposed || payload.id !== id || !saved) return;
        const prior = new Map(saved.items.map((m) => [m.fileName, m]));
        const names = new Set(payload.names);
        const all = payload.names ? saved.items.filter((m) => !names.has(m.fileName)) : [];
        for (const row of payload.items) {
          const old = prior.get(row.fileName);
          all.push(old && JSON.stringify(old) === JSON.stringify(row) ? old : row);
        }
        const next = all.sort((a, b) => a.name.localeCompare(b.name));
        if (next.length === saved.items.length && next.every((m, i) => saved.items[i] === m)) return;
        saved.items = next;
        saved.at = Date.now();
        saved.count = next.length;
        redraw((v) => v + 1);
      },
    );
    const errors = listen<string>("mod-watch-error", (e) => {
      if (!disposed) setFileError(e.payload);
    });
    off
      .then(() => {
        if (!disposed) return invoke("observe_mods", { instanceId: id });
      })
      .catch((e) => setFileError(String(e)));
    return () => {
      disposed = true;
      const saved = cache.current.get(cacheKey);
      if (saved) saved.at = 0;
      void off.then((f) => f());
      void errors.then((f) => f());
      void invoke("observe_mods", { instanceId: null });
    };
  }, [cacheKey, tab]);
  function setContentItems(change: (prev: InstalledMod[]) => InstalledMod[]) {
    const saved = cache.current.get(cacheKey);
    if (saved) {
      saved.items = change(saved.items);
      redraw((v) => v + 1);
    }
  }

  const changeFile = async (item: InstalledMod, remove = false) => {
    if (!activeInstance || busyFiles.has(item.fileName)) return;
    const current = generation.current;
    const name = item.fileName;
    const snapshot = cache.current.get(cacheKey);
    if (snapshot) snapshot.at = 0;
    setFileError("");
    setBusyFiles((prev) => new Map(prev).set(name, remove ? item.enabled : !item.enabled));
    try {
      if (remove) {
        await api.deleteInstalledContent(activeInstance.id, contentKind, name);
        if (current === generation.current) setContentItems((prev) => prev.filter((row) => row !== item));
        onModsChanged();
      } else {
        const fileName = await api.toggleInstalledContent(activeInstance.id, contentKind, name);
        if (current === generation.current) {
          if (snapshot) snapshot.at = Date.now();
          setContentItems((prev) =>
            prev.map((row) => (row === item ? { ...row, fileName, enabled: !row.enabled } : row)),
          );
        }
      }
    } catch (err) {
      if (current === generation.current) setFileError(String(err));
    } finally {
      if (current === generation.current)
        setBusyFiles((prev) => {
          const next = new Map(prev);
          next.delete(name);
          return next;
        });
    }
  };

  const kindOptions = [
    { value: "mod", label: t.instances.contentMods },
    { value: "resourcepack", label: t.instances.contentPacks },
    { value: "shader", label: t.instances.contentShaders },
  ] satisfies { value: ContentKind; label: string }[];
  function switchKind(kind: ContentKind) {
    if (kind === contentKind) return;
    setFileSearch("");
    setContentKind(kind);
  }
  const picker = (
    <div className="file-kinds" data-hint={contentItems.length
      ? contentItems.length + " · " + formatBytes(contentItems.reduce((sum, item) => sum + item.sizeBytes, 0))
      : undefined}>
      <SlateSegmented<ContentKind> value={contentKind} options={kindOptions} onChange={switchKind} />
      <SlateSelect value={contentKind} options={kindOptions} onChange={(v) => switchKind(v as ContentKind)} />
    </div>
  );
  const addButton = (
    <button className="ui-btn file-add" aria-label={tr("Добавить")} aria-haspopup="menu" onClick={(e) => menu(e, [
      [t.instances.browseModsForInstance, onOpenBrowse],
      [t.instances.importFile, onImportFile],
      [t.import.addByUrl, onOpenUrlImport],
    ])}>
      <Plus size={15} /> {tr("Добавить")}
    </button>
  );
  const openMods = () => api.openFolder(`mods:${activeInstance.id}`);
  const showMods = contentKind === "mod" && !loadingContent && !!(contentItems.length || cache.current.get(cacheKey)?.count);
  const filteredFiles = contentKind !== "mod" && fileSearch.trim()
    ? contentItems.filter((item) => (item.name + " " + item.fileName).toLowerCase().includes(fileSearch.trim().toLowerCase()))
    : contentItems;

  const matchedJavaLabel = (inst: Instance): string => {
    if (inst.javaPath) {
      const found = javaRuntimes.find((j) => j.path.toLowerCase() === inst.javaPath?.toLowerCase());
      return found ? `Java ${found.majorVersion}` : t.instances.customJavaLabel;
    }
    const parts = inst.mcVersion.split(".").map((n) => parseInt(n, 10));
    const major = parts[0] ?? 1;
    const minor = parts[1] ?? 0;
    const patch = parts[2] ?? 0;
    const req = major >= 26 ? 25 : minor >= 21 || (minor === 20 && patch >= 5) ? 21 : minor >= 17 ? 17 : 8;
    const found = javaRuntimes.find((j) => j.majorVersion === req);
    return found ? `Java ${found.majorVersion}` : `${t.instances.autoJava} (${req})`;
  };

  const isPreparingActive = activeInstance !== null && preparingId === activeInstance.id;
  const activeInstDownload =
    activeDownload &&
    !activeDownload.done &&
    activeInstance &&
    activeDownload.instanceId === activeInstance.id
      ? activeDownload
      : null;

  const progressPct =
    activeInstDownload && activeInstDownload.totalFiles > 0
      ? Math.min(100, Math.round((activeInstDownload.completedFiles / activeInstDownload.totalFiles) * 100))
      : 0;

  return (
    <div ref={page} className="instance-page h-full overflow-y-auto px-7 py-5 animate-page-enter">
      <div className="max-w-[1360px] mx-auto flex flex-col gap-4">
        <div className="flex items-center gap-3 text-[13px] text-[var(--text-secondary)]">
          <button className="inline-flex gap-2 items-center hover:text-white" onClick={onBack}>
            <ArrowLeft size={16} />
            {t.instances.allInstances}
          </button>
          <button
            className="ml-auto inline-flex items-center gap-2 hover:text-white"
            onClick={() => window.dispatchEvent(new Event("mini"))}
          >
            <Minimize2 size={14} />
            {tr("Мини")}
          </button>
        </div>
        {/* Active Instance Spotlight Panel */}
        <section
          style={
            {
              "--pack-tone": activeInstance.accentColor || loaderDotColor(activeInstance.loader),
            } as React.CSSProperties
          }
          className="rounded-[16px] bg-[#19191b] overflow-hidden instance-hero"
        >
          <div className="p-6 flex items-center justify-between gap-5">
            <div className="flex-1 min-w-0 flex flex-col gap-4">
              {/* Meta status line */}
              <div className="flex items-center gap-2.5 text-[12px] font-mono-num">
                <span
                  className="w-2 h-2 rounded-full shrink-0 t-smooth"
                  style={{
                    backgroundColor: activeInstance.isRunning
                      ? "#4cc38a"
                      : activeInstance.accentColor || loaderDotColor(activeInstance.loader),
                  }}
                />
                <span className="text-[#ededed]">
                  {loaderDisplayName(activeInstance.loader)}
                  {activeInstance.loaderVersion ? ` ${activeInstance.loaderVersion}` : ""}
                </span>
                <span className="text-[#85858b]">·</span>
                <span className="text-[#a1a1a6]">Minecraft {activeInstance.mcVersion}</span>
                <span className="text-[#85858b]">·</span>
                <span
                  className={
                    activeInstance.isRunning
                      ? "text-[#4cc38a]"
                      : isPreparingActive
                        ? "text-[#d9a05b]"
                        : "text-[#85858b]"
                  }
                >
                  {activeInstance.isRunning
                    ? t.common.running
                    : isPreparingActive
                      ? t.common.preparing
                      : t.common.idle}
                </span>
              </div>

              {/* Instance title + optional custom icon & notes */}
              <div className="flex items-center gap-3.5 min-w-0">
                {activeInstance.iconDataUrl && (
                  <img
                    src={activeInstance.iconDataUrl}
                    alt=""
                    className="instance-icon w-11 h-11 rounded-[10px] object-cover border border-[rgba(237,237,237,0.12)] bg-[#141415] shrink-0"
                  />
                )}
                <div className="min-w-0">
                  <h2 className="text-[28px] leading-[1.1] font-medium text-[#ededed] tracking-[-0.015em] truncate">
                    {activeInstance.name}
                  </h2>
                  {activeInstance.notes && (
                    <p className="text-[13px] text-[#a1a1a6] truncate mt-1">{activeInstance.notes}</p>
                  )}
                </div>
              </div>

              {/* Quiet numeric stats strip */}
              <div className="instance-facts">
                {layout.show("mods") && <div className="flex flex-col gap-1">
                  <span className="text-[12px] text-[#85858b]">{t.instances.modsCount}</span>
                  <span className="text-[18px] leading-6 font-medium font-mono-num text-[#ededed]">
                    {cache.current.get(activeInstance.id + ":mod")?.items.length ?? activeInstance.modCount}
                  </span>
                </div>}
                {layout.show("memory") && <div className="flex flex-col gap-1">
                  <span className="text-[12px] text-[#85858b]">{t.instances.memory}</span>
                  <span className="text-[18px] leading-6 font-medium font-mono-num text-[#ededed]">
                    {activeInstance.memoryMb} {t.common.mb}
                  </span>
                </div>}
                {layout.show("java") && <div className="flex flex-col gap-1">
                  <span className="text-[12px] text-[#85858b]">{t.instances.javaRuntime}</span>
                  <span className="text-[18px] leading-6 font-medium font-mono-num text-[#ededed]">
                    {matchedJavaLabel(activeInstance)}
                  </span>
                </div>}
                {layout.show("playtime") && <div className="flex flex-col gap-1">
                  <span className="text-[12px] text-[#85858b]">{t.instances.playtime}</span>
                  <span className="text-[18px] leading-6 font-medium font-mono-num text-[#ededed]">
                    {activeInstance.playTimeSecs > 0
                      ? formatPlaytime(activeInstance.playTimeSecs, lang)
                      : "—"}
                  </span>
                </div>}
              </div>

              {/* Actions row */}
              <div className="instance-actions flex items-center flex-wrap gap-2">
                {activeInstance.isRunning ? (
                  <button
                    type="button"
                    onClick={() => onStop(activeInstance.id)}
                    className="h-10 px-5 rounded-[8px] bg-[#e5484d] hover:bg-[#ed555a] text-white text-[14px] font-medium flex items-center gap-2 t-fast active:scale-[0.97] cursor-pointer"
                  >
                    <Square size={14} strokeWidth={1.75} />
                    <span>{t.instances.stop}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isPreparingActive}
                    onClick={() => onLaunch(activeInstance)}
                    className="h-10 px-5 rounded-[8px] bg-[#ededed] hover:bg-white disabled:opacity-65 text-[#141415] text-[14px] font-medium flex items-center gap-2.5 t-fast active:scale-[0.97] cursor-pointer"
                  >
                    {isPreparingActive ? (
                      <SlateSpinner size={15} className="text-[#141415]" />
                    ) : (
                      <Play size={15} strokeWidth={2} className="fill-current" />
                    )}
                    <span>{isPreparingActive ? t.common.preparing : t.instances.play}</span>
                    {!isPreparingActive && (
                      <kbd className="font-mono-num text-[11px] px-1.5 py-0.5 rounded-[4px] bg-[#141415]/10 text-[#141415]/70">
                        Enter
                      </kbd>
                    )}
                  </button>
                )}

                {last && !activeInstance.isRunning && <button
                  type="button" className="ui-btn" disabled={isPreparingActive}
                  title={last.name} onClick={() => onLaunch(activeInstance, last.server ?? undefined, "resume")}>
                  {tr("Продолжить игру")} <span className="truncate max-w-32 text-white/60">{last.name}</span>
                </button>}
                {layout.show("browse") && <button
                  type="button"
                  onClick={onOpenBrowse}
                  className="h-10 px-3.5 rounded-[8px] bg-[#232325] hover:bg-[#2a2a2d] border border-[rgba(237,237,237,0.1)] btn-secondary-highlight text-[13px] text-[#ededed] flex items-center gap-2 t-fast active:scale-[0.98] cursor-pointer"
                >
                  <Compass size={15} strokeWidth={1.5} className="text-[#a1a1a6]" />
                  <span>{t.instances.browseModsForInstance}</span>
                </button>}

                {layout.show("configure") && <button
                  type="button"
                  onClick={() => onOpenEdit(activeInstance)}
                  className="h-10 px-3.5 rounded-[8px] bg-[#232325] hover:bg-[#2a2a2d] border border-[rgba(237,237,237,0.08)] text-[13px] text-[#a1a1a6] hover:text-[#ededed] flex items-center gap-2 t-fast active:scale-[0.98] cursor-pointer"
                >
                  <Settings2 size={15} strokeWidth={1.5} />
                  <span>{t.instances.configure}</span>
                </button>}

                {layout.show("folder") && <button
                  type="button"
                  onClick={() => api.openFolder(`instance:${activeInstance.id}`)}
                  className="h-10 px-3 rounded-[8px] bg-transparent hover:bg-[#232325] border border-[rgba(237,237,237,0.08)] text-[13px] text-[#a1a1a6] hover:text-[#ededed] flex items-center gap-2 t-fast active:scale-[0.98] cursor-pointer"
                >
                  <FolderOpen size={15} strokeWidth={1.5} />
                  <span>{t.common.openFolder}</span>
                </button>}
                <button type="button" className="instance-action" aria-haspopup="menu"
                  onClick={(e) => menu(e, [
                    [tr("Экспорт сборки (.mrpack)"), () => setExporting(true)],
                    [tr("Сравнить сборки"), () => setComparing(activeInstance.id)],
                    [tr("Создать ярлык"), async () => {
                      try {
                        await invoke("create_shortcut", { instanceId: activeInstance.id });
                        setUndoNote(tr("Ярлык создан на рабочем столе"));
                      } catch (e) {
                        setUndoNote(String(e));
                      }
                      setTimeout(() => setUndoNote(""), 4000);
                    }],
                    [tr("Настроить страницу"), layout.open],
                  ])}>
                  {tr("Ещё")} <ChevronDown size={14} />
                </button>
                {exporting && <ExportDialog instance={activeInstance} close={() => setExporting(false)} />}
                {layout.dialog}
                {comparing === activeInstance.id && <CompareDialog instance={activeInstance} instances={instances} close={() => setComparing("")} />}
              </div>
            </div>

            {/* Right Material Moment */}
            <div className="flex flex-col items-end justify-between self-stretch shrink-0 gap-3">
              <Cover key={activeInstance.id} id={activeInstance.id}>
                <Landscape id={activeInstance.id} />
              </Cover>
              {activeAccount && (
                <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-[8px] bg-[#141415] border border-[rgba(237,237,237,0.08)]">
                  <PlayerHead
                    username={activeAccount.username}
                    skinUrl={activeAccount.skinUrl}
                    skinDataUrl={activeAccount.skinDataUrl}
                    size={20}
                  />
                  <span className="text-[12px] text-[#ededed]">{activeAccount.username}</span>
                  <span className="font-mono-num text-[11px] text-[#85858b]">
                    {activeAccount.kind === "microsoft" ? t.common.microsoft : t.common.offline}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Docked telemetry progress bar during downloads */}
          {activeInstDownload && (
            <div className="border-t border-[rgba(237,237,237,0.08)] bg-[#141415]/70 px-6 py-3 flex flex-col gap-2 animate-slate-enter">
              <div className="flex items-center justify-between text-[12px] font-mono-num">
                <span className="text-[#ededed]">{activeInstDownload.stage}</span>
                <div className="flex items-center gap-3 text-[#a1a1a6]">
                  <span>
                    {activeInstDownload.completedFiles} / {activeInstDownload.totalFiles} {t.common.files}
                  </span>
                  {activeInstDownload.speedBytesPerSec > 0 && (
                    <span>{formatSpeed(activeInstDownload.speedBytesPerSec)}</span>
                  )}
                  {activeInstDownload.activeThreads > 0 && (
                    <span className="text-[#85858b]">
                      {activeInstDownload.activeThreads} {t.common.threads}
                    </span>
                  )}
                  <span className="text-[#4cc38a]">{progressPct}%</span>
                </div>
              </div>
              <div className="h-1 w-full rounded-full bg-[#232325] overflow-hidden">
                <div
                  className="h-full bg-[#4cc38a]"
                  style={{
                    width: `${Math.max(4, progressPct)}%`,
                    transition: "width 180ms cubic-bezier(0.22, 1, 0.36, 1)",
                  }}
                />
              </div>
            </div>
          )}
        </section>

        {undoNote && <p role="status" className="text-[13px] break-words">{undoNote}</p>}
        <InstanceTools
          key={`tools:${activeInstance.id}`}
          tab={tab}
          onTab={setTab}
          instance={activeInstance}
          disabled={activeInstance.isRunning || isPreparingActive}
          launch={onLaunch}
          changed={() => {
            const saved = cache.current.get(activeInstance.id + ":mod");
            if (saved) saved.at = 0;
            refreshFiles((v) => v + 1);
            onModsChanged();
          }}
        >
          {/* Installed Content Panel */}
          <div className="flex flex-col gap-3">
            {!showMods && (
              <div className="instance-content-bar">
                {picker}
                {!!contentItems.length && contentKind !== "mod" &&
                  <FileSearch value={fileSearch} onChange={setFileSearch}
                    label={contentKind === "shader" ? tr("Поиск шейдеров") : tr("Поиск ресурспаков")} />}
                {addButton}
                {contentKind === "mod" && <button className="instance-icon-action" title={t.instances.modFilesDir}
                  aria-label={t.instances.modFilesDir} onClick={openMods}><FolderOpen size={16} /></button>}
              </div>
            )}
            {treeFor === activeInstance.id && <DependencyTree instanceId={activeInstance.id} close={() => setTreeFor("")} />}
            {preview && contentKind === "shader" && (
              <SlateDialog title={preview.title} close={() => setPreview(null)}>
                {preview.url ? (
                  <img src={preview.url} alt={preview.title} className="w-full max-h-[60vh] rounded-lg object-contain" />
                ) : tr("Автор не добавил превью")}
              </SlateDialog>
            )}
            {/* Content list */}
            {fileError && (
              <p role="alert" className="text-sm text-red-400">
                {fileError}
              </p>
            )}
            {loadingContent ? (
              <Skeleton />
            ) : showMods ? (
              <ModList
                picker={picker}
                add={addButton}
                openFolder={openMods}
                dependencies={() => setTreeFor(activeInstance.id)}
                disabled={activeInstance.isRunning || isPreparingActive}
                key={cacheKey}
                id={activeInstance.id}
                items={contentItems}
                replace={(items) => {
                  setContentItems(() => items);
                }}
                changed={(force) => {
                  const s = cache.current.get(cacheKey);
                  if (s) {
                    s.at = force ? 0 : Date.now();
                    s.count = s.items.length;
                  }
                  if (force) refreshFiles((v) => v + 1);
                  if (force || s?.count !== activeInstance.modCount) onModsChanged();
                }}
              />
            ) : contentItems.length === 0 ? (
              <div className="instance-empty">
                <Package size={24} strokeWidth={1.5} />
                <strong>{contentKind === "mod" ? t.instances.noModsHint
                  : contentKind === "shader" ? tr("В сборке пока нет шейдеров") : tr("В сборке пока нет ресурспаков")}</strong>
              </div>
            ) : (
              <div className="max-h-[336px] overflow-y-auto">
                {!filteredFiles.length && <p className="p-4 text-[var(--text-secondary)]">{tr("Ничего не найдено")}</p>}
                {filteredFiles.map((item) => (
                  <div key={item.fileName.replace(/\.disabled$/, "")} className="file-row">
                    <InstalledIcon item={item} instanceId={activeInstance.id} />
                    <FileName item={item} enabled={busyFiles.get(item.fileName) ?? item.enabled} />
                    {contentKind === "shader" && (
                      <button className="instance-icon-action row-more" title={tr("Превью шейдера")}
                        aria-label={tr("Превью · ") + item.name} onClick={() => showShader(item)}>
                        <Eye size={16} />
                      </button>
                    )}
                    <button className="instance-icon-action row-more" aria-haspopup="menu"
                      aria-label={tr("Действия · ") + item.name}
                      onClick={(e) => menu(e, [
                        [item.enabled ? tr("Отключить") : tr("Включить"), () => changeFile(item), busyFiles.has(item.fileName)],
                        [t.common.delete, async () => {
                          if (await askConfirm(tr("Удалить «") + item.name + "»?", t.common.delete, true)) {
                            void changeFile(item, true);
                          }
                        }, busyFiles.has(item.fileName)],
                      ])}>
                      <Ellipsis size={16} />
                    </button>
                    <SlateSwitch
                      checked={busyFiles.get(item.fileName) ?? item.enabled}
                      disabled={busyFiles.has(item.fileName)}
                      onChange={() => changeFile(item)}
                      ariaLabel={item.name}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        </InstanceTools>
      </div>
    </div>
  );
}
