import { version as buildVersion } from "../package.json";
import { usePackTransfer } from "./packTransfer";
import type { Network } from "./network";
import { blocked, NetworkPresence, RoomEffects, useOnline, type Statuses } from "./online";
import { within } from "./startup";
import { createPortal } from "react-dom";
import { Language, translators, translate } from "./translate";
import { morph } from "./transitions";
import { clearRoom, currentGuest, hosted, invitations, proxyRoom, type LanPorts } from "./rooms";
import { useMySkin } from "./coopSkins";
import { askConfirm, ConfirmHost } from "./components/Dialog";
import { LaunchStages } from "./components/LaunchStages";
import { DuplicateDialog } from "./components/InstanceExtras";
import { useNavHistory } from "./navHistory";
import {SidebarGrip} from "./components/Appearance"
import {BatchControl} from "./components/Downloads"
import {Overlays} from "./components/WorkspaceUI"
import { invoke } from "@tauri-apps/api/core";
import {CircleCheck, CircleAlert, X} from "lucide-react";
import {listen as listenInvites} from "@tauri-apps/api/event";
import { Downloads } from "./components/Downloads";
import { Wallpaper,compact,MiniPlayer } from "./components/Personalize";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api,isTauri } from "./api";
import { LOCALES } from "./i18n";
import type {
  AppConfig,
  CoopStatus,
  DownloadProgressEvent,
  GameLogEvent,
  GameStatusEvent,
  ImportResult,
  InspectedFile,
  Instance,
  JavaRuntime,
  LanguageCode,
  NavPage,
  PublicAccount,
  SystemInfo,
  UpdateInfo,
} from "./types";
import { TitleBar } from "./components/TitleBar";
import { Sidebar } from "./components/Sidebar";
import { InstancesView } from "./components/InstancesView";
import { BrowseView } from "./components/BrowseView";
import { CoopView } from "./components/CoopView";
import { AccountsView } from "./components/AccountsView";
import { ConsoleView } from "./components/ConsoleView";
import { SettingsView } from "./components/SettingsView";
import {
  CreateInstanceModal,
  EditInstanceModal,
} from "./components/InstanceModals";
import { ModHelper, type ModHelperHandle } from "./components/ModHelper";
import { CommandPalette } from "./components/CommandPalette";
import { SplashScreen } from "./components/SplashScreen";
import { DragDropOverlay } from "./components/DragDropOverlay";
import { UrlImportModal } from "./components/UrlImportModal";
import { ImportReviewModal } from "./components/ImportReviewModal";

interface ToastNotice {
  id: number;
  text: string;
  tone: "neutral" | "error";
}

const IDLE_COOP: CoopStatus = {
  mode: "idle",
  roomName: "",
  inviteCode: null,
  localPort: null,
  targetPort: null,
  connectedPeers: 0,
  activeStreams: 0,
  bytesSent: 0,
  bytesReceived: 0,
  relayUrl: null,
  lanBroadcasting: false,
};

export const App: React.FC = () => {
  const [updateShortcut, setUpdateShortcut] = useState(0);
  const [sidebar, setSidebar] = useState<"full" | "icons" | "hidden">(() => {
    const saved = localStorage.getItem("slate.sidebar.mode");
    if (saved === "full" || saved === "icons" || saved === "hidden") return saved;
    return localStorage.getItem("slate.sidebar.hidden") === "1" ? "hidden" : "full";
  });
  const toggleSidebar = useCallback(() => setSidebar(v => v === "full" ? "icons" : v === "icons" ? "hidden" : "full"), []);
  useEffect(() => localStorage.setItem("slate.sidebar.mode", sidebar), [sidebar]);
  const [detailId,setDetailId]=useState<string|null>(null);
  const [activePage, setActivePage] = useState<NavPage>("instances");
  const [appVersion, setAppVersion] = useState(buildVersion);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [systemInfo, setSystemInfo] = useState<SystemInfo | null>(null);
  const [rawInstances, setInstances] = useState<Instance[]>([]);
  const [order,reorder]=useState<string[]>(()=>JSON.parse(localStorage.getItem("instanceOrder")||"[]"))
  const instances=useMemo(()=>{
    const rank=new Map(order.map((id,i)=>[id,i]))
    return [...rawInstances].sort((a,b)=>(rank.get(a.id)??order.length)-(rank.get(b.id)??order.length))
  },[rawInstances,order])
  const [accounts, setAccounts] = useState<PublicAccount[]>([]);
  const [javaRuntimes, setJavaRuntimes] = useState<JavaRuntime[]>([]);

  // Startup splash state
  const [splashVisible, setSplashVisible] = useState(true);
  const [bootError, setBootError] = useState("");
  const [attempt, retry] = useState(0);
  const [splashMounted, setSplashMounted] = useState(true);
  const [splashProgress, setSplashProgress] = useState(18);
  const [splashStage, setSplashStage] = useState("Slate");

  // Auto-updater state
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [checkingUpdates, setCheckingUpdates] = useState(false);

  // Built-in P2P Multiplayer (iroh) state
  const langRef = useRef<LanguageCode>("ru");
  const [statuses, setStatuses] = useState<Statuses>({});
  const [networks, setNetworks] = useState<Record<string, Network>>({});
  const updateNetwork = useCallback((key: string, data?: Network) => setNetworks((all) => {
    if (data) return { ...all, [key]: data };
    const { [key]: _, ...rest } = all;
    return rest;
  }), []);
  const applyStatus = useCallback((st: CoopStatus) => setStatuses((all) => {
    if (!st.roomKey) return st.mode === "idle" ? {} : all;
    if (st.mode !== "idle") return { ...all, [st.roomKey]: st };
    const { [st.roomKey]: _, ...rest } = all;
    return rest;
  }), []);
  const [lanPorts, setLanPorts] = useState<LanPorts>({});

  // Drag-and-drop & smart file import review state
  const [dragActive, setDragActive] = useState(false);
  const [droppingPack, setDroppingPack] = useState(false);
  const [dragCount, setDragCount] = useState(0);
  const [pendingImportFiles, setPendingImportFiles] = useState<
    InspectedFile[] | null
  >(null);

  const [activeInstanceId, setActiveInstanceId] = useState<string | null>(null);
  const [preparingId, setPreparingId] = useState<string | null>(null);
  const [batches,setBatches]=useState<string[]>([])
  const [activeDownload, setActiveDownload] =
    useState<DownloadProgressEvent | null>(null);
  const history=useRef<GameLogEvent[]>([])
  const consoleActive=useRef(false)
  consoleActive.current=activePage==="console"
  const [,renderLogs]=useState(0)
  const setLogs=useCallback((update:React.SetStateAction<GameLogEvent[]>)=>{
    history.current=typeof update==="function"?update(history.current):update
    if(consoleActive.current)renderLogs(v=>v+1)
  },[])
  const [lastStatus, setLastStatus] = useState<GameStatusEvent | null>(null);
  const [unreadErrors, setUnreadErrors] = useState(0);

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [urlImportOpen, setUrlImportOpen] = useState(false);
  const [editingInstance, setEditingInstance] = useState<Instance | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [invite,setInvite]=useState<{name:string,code:string}>();
  useEffect(()=>{
    if(!isTauri())return;
    const off=listenInvites<{name:string,code:string}>("friend-invite",event=>setInvite(event.payload));
    return ()=>{void off.then(f=>f()).catch(()=>{})}
  },[]);
  const [mini,setMini]=useState(false);
  // Come online for saved friends as soon as Slate starts, on any page.
  useEffect(()=>{
    invoke<string[]>("social",{action:"list"})
      .then(list=>list.length?invoke("social",{action:"copy"}):null)
      .catch(()=>{});
  },[]);
  const [notices, setNotices] = useState<ToastNotice[]>([]);
  const noticeId=useRef(0);

  const lang: LanguageCode =
    config && config.language in LOCALES
      ? (config.language as LanguageCode)
      : "ru";
  const t = LOCALES[lang];
  const tr = translators[lang];
  langRef.current = lang;

  const notify = useCallback(
    (text: string, tone: "neutral" | "error" = "neutral") => {
      const id = ++noticeId.current;
      setNotices(prev=>[...prev.filter(n=>n.text!==text).slice(-2),{id,text,tone}]);
      setTimeout(() => {
        setNotices(prev=>prev.filter(n=>n.id!==id));
      }, 4200);
    },
    []
  );

  useEffect(()=>{
    const enter=()=>{compact(true).then(()=>setMini(true)).catch(e=>notify(String(e),"error"))};
    window.addEventListener("mini",enter);
    return ()=>window.removeEventListener("mini",enter)
  },[notify]);
  useEffect(()=>{
    const show=(event:Event)=>notify((event as CustomEvent<string>).detail,"error");
    window.addEventListener("slate-error",show);
    return ()=>window.removeEventListener("slate-error",show)
  },[notify]);
  const refreshInstances = useCallback(async () => {
    const list = await api.listInstances();
    setInstances(list);
    setActiveInstanceId((cur) => {
      if (cur && list.some((i) => i.id === cur)) return cur;
      return list[0]?.id ?? null;
    });
  }, []);

  const refreshAccounts = useCallback(async () => {
    const [accs, cfg] = await Promise.all([api.listAccounts(), api.getConfig()]);
    setAccounts(accs);
    setConfig(cfg);
  }, []);

  const refreshJava = useCallback(async () => {
    const runtimes = await api.detectJavaRuntimes();
    setJavaRuntimes(runtimes);
  }, []);

  const checkUpdates = useCallback(
    async (silent = false) => {
      setCheckingUpdates(true);
      try {
        const info = await api.checkForUpdates();
        setUpdateInfo(info);
        if (!silent && !info.hasUpdate) {
          notify(t.updater.upToDate);
        }
      } catch (err) {
        if (!silent) notify(String(err), "error");
      } finally {
        setCheckingUpdates(false);
      }
    },
    [notify, t.updater.upToDate]
  );

  // Staged initial bootstrap with instant frame-1 boot splash handoff
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const bootStart =
        (window as unknown as { __SLATE_BOOT_TS__?: number }).__SLATE_BOOT_TS__ ??
        performance.now();

      const [ver, cfg, sys, insts, accs, coop] = await within(Promise.all([
        within(api.getAppVersion(), 3000, "version").catch(() => buildVersion),
        api.getConfig(),
        api.getSystemInfo(),
        api.listInstances(),
        api.listAccounts(),
        within(api.coopGetStatuses(), 3000, "coop").catch(() => [] as CoopStatus[]),
      ]), 20000, tr("Превышено время ожидания"));
      if (cancelled) return;
      const loc =
        cfg.language in LOCALES
          ? LOCALES[cfg.language as LanguageCode]
          : LOCALES.ru;
      setAppVersion(ver);
      setConfig(cfg);
      setSystemInfo(sys);
      setInstances(insts);
      setAccounts(accs);
      coop.forEach(applyStatus);

      const initialId =
        cfg.activeInstanceId && insts.some((i) => i.id === cfg.activeInstanceId)
          ? cfg.activeInstanceId
          : insts[0]?.id ?? null;
      setActiveInstanceId(initialId);

      setSplashStage(loc.splash.ready);
      setSplashProgress(100);

      // Measure from frame-1 HTML paint so the 1.1s slab impact lands smoothly without extra delay
      const elapsed = performance.now() - bootStart;
      const waitMs = Math.max(0, 1180 - elapsed);
      setTimeout(() => {
        if (cancelled) return;
        setSplashVisible(false);
        setTimeout(() => {
          if (!cancelled) setSplashMounted(false);
        }, 340);
      }, waitMs);

      // Detect Java runtimes & check GitHub updates quietly without blocking startup
      api
        .detectJavaRuntimes()
        .then((javas) => {
          if (!cancelled) setJavaRuntimes(javas);
        })
        .catch(() => {});

      api
        .checkForUpdates()
        .then((info) => {
          if (!cancelled) setUpdateInfo(info);
        })
        .catch(() => {});
    })().catch(error => {
      if (!cancelled) setBootError(String(error) || "Slate");
    });

    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const handleImportCompleted = useCallback(
    async (res: ImportResult) => {
      await refreshInstances();
      if (res.createdInstance) {
        setActiveInstanceId(res.createdInstance.id);setDetailId(res.createdInstance.id);
        setActivePage("instances");
        notify(`${t.browse.modpackInstalledNotice}: ${res.createdInstance.name}`);
      } else if (res.imported.length > 0) {
        const names = res.imported
          .map((e) => e.message)
          .slice(0, 2)
          .join(", ");
        const extra =
          res.imported.length > 2 ? ` +${res.imported.length - 2}` : "";
        notify(`${t.import.importedNotice}: ${names}${extra}`);
      }
    },
    [
      notify,
      refreshInstances,
      t.browse.modpackInstalledNotice,
      t.import.importedNotice,
    ]
  );

  const importingDrop = useRef(false);
  const inspectAndOpenImportReview = useCallback(
    async (paths: string[], dropped = false) => {
      if (!paths.length || importingDrop.current || pendingImportFiles) return;
      importingDrop.current = true;
      try {
        const inspected = await api.inspectLocalFiles(paths);
        const pack = inspected[0];
        // Only skip review for a single self-describing pack.
        if (dropped && paths.length === 1 && pack?.isModpack &&
            pack.detectedKind === "modrinth_pack" && pack.suggestedMcVersion) {
          notify(`${t.common.installing} · ${pack.fileName}`);
          const result = await api.executeImportPlan({
            paths, mode: "new_instance",
          });
          await handleImportCompleted(result);
        } else if (inspected.length > 0) {
          setPendingImportFiles(inspected);
        }
      } catch (err) {
        notify(String(err), "error");
      } finally {
        importingDrop.current = false;
      }
    },
    [notify, handleImportCompleted, pendingImportFiles, t.common.installing]
  );

  const handlePickImportFiles = useCallback(async () => {
    try {
      const paths = await api.pickImportFiles();
      if (paths.length > 0) {
        await inspectAndOpenImportReview(paths);
      }
    } catch (err) {
      notify(String(err), "error");
    }
  }, [inspectAndOpenImportReview, notify]);

  // WebView2 provides native paths through Tauri, not browser File objects.
  useEffect(() => {
    let disposed = false;
    let unsubDrop: (() => void) | undefined;
    api
      .onDragDrop(async (ev) => {
        if (disposed) return;
        if (ev.type === "enter") {
          setDroppingPack(ev.paths?.length === 1 && /\.mrpack$/i.test(ev.paths[0]));
          setDragCount(ev.paths?.length ?? 0);
          setDragActive(true);
        } else if (ev.type === "over") {
          setDragActive(true);
        } else if (ev.type === "leave") {
          setDragActive(false);
          setDragCount(0);
        } else if (ev.type === "drop") {
          setDragActive(false);
          setDragCount(0);
          if (ev.paths && ev.paths.length > 0) {
            await inspectAndOpenImportReview(ev.paths, true);
          }
        }
      })
      .then((u) => {
        if (disposed) u();
        else unsubDrop = u;
      })
      .catch((err) => notify(String(err), "error"));

    return () => {
      disposed = true;
      unsubDrop?.();
    };
  }, [inspectAndOpenImportReview, notify]);

  // Subscribe to native Rust telemetry & P2P events
  useEffect(() => {
    let unsubDownload: (() => void) | undefined;
    let unsubLog: (() => void) | undefined;
    let unsubStatus: (() => void) | undefined;
    let unsubLan: (() => void) | undefined;
    let unsubCoop: (() => void) | undefined;

    api
      .onDownloadProgress((ev) => {
        if(ev.done && ev.totalFiles>0 && !ev.taskId.startsWith("launch-") && ev.taskId!=="slate-update")notify(tr("Загрузка завершена · ")+ev.stage);
        if(/^(client|libs|assets|modpack|mrpack)-/.test(ev.taskId))setBatches(ids=>ev.done?ids.filter(id=>id!==ev.taskId):ids.includes(ev.taskId)?ids:[...ids,ev.taskId])
        if (ev.taskId !== "slate-update") setActiveDownload(ev.done ? null : ev);
      })
      .then((u) => {
        unsubDownload = u;
      });

    let pendingLogs:GameLogEvent[]=[]
    const flush=()=>{if(!pendingLogs.length)return;const batch=pendingLogs;pendingLogs=[]
      setLogs(prev=>prev.concat(batch).slice(-1200))
      const errors=batch.filter(l=>l.level==="ERROR").length;if(errors)setUnreadErrors(n=>n+errors)
    }
    const logTimer=setInterval(flush,180)
    api
      .onGameLog((ev) => {
        pendingLogs.push(ev);if(pendingLogs.length>=512)flush()
      })
      .then((u) => {
        unsubLog = u;
      });

    api
      .onGameStatus((ev) => {
        flush();setLastStatus(ev);
        if (ev.status === "running") {
          setPreparingId(null);
          setInstances((prev) =>
            prev.map((i) =>
              i.id === ev.instanceId ? { ...i, isRunning: true } : i
            )
          );
        } else if (ev.status === "stopped" || ev.status === "crashed") {
          setPreparingId(null);
          setLanPorts(({ [ev.instanceId]: _, ...rest }) => rest);
          refreshInstances();
          if (ev.status === "crashed") {
            setActivePage("console");
            notify(`Minecraft exited (${ev.exitCode ?? -1})`, "error");
          }
        }
      })
      .then((u) => {
        unsubStatus = u;
      });

    api
      .onLanPortDetected((ev) => {
        setLanPorts((ports) => ({ ...ports, [ev.instanceId]: ev.port }));
        notify(`LAN · 127.0.0.1:${ev.port}`);
      })
      .then((u) => {
        unsubLan = u;
      });

    api
      .onCoopStatus((st) => {
        if (st.deletedRoom) clearRoom(st.deletedRoom);
        if (st.disconnectedRoom) blocked.add(st.disconnectedRoom);
        if (st.notice) notify(translate(langRef.current, st.notice), "error");
        applyStatus(st);
      })
      .then((u) => {
        unsubCoop = u;
      });

    return () => {
      clearInterval(logTimer);unsubDownload?.();
      unsubLog?.();
      unsubStatus?.();
      unsubLan?.();
      unsubCoop?.();
    };
  }, [notify, refreshInstances, tr]);

  // Join and leave notices work on every page.
  const roster = useRef<Map<string, string>>(new Map());
  useEffect(() => {
    const next = new Map<string, string>();
    for (const st of Object.values(statuses)) {
      if (st.mode !== "host") continue;
      for (const p of st.players ?? []) if (!p.host) next.set(st.roomKey + ":" + p.id, p.name);
    }
    for (const [id, name] of next) if (!roster.current.has(id)) notify(tr("{0}: подключение к комнате", name));
    for (const [id, name] of roster.current) if (!next.has(id)) notify(tr("{0} вышел из комнаты", name));
    roster.current = next;
  }, [statuses, notify]);

  // The single status shown in the title bar and the sidebar.
  const coopStatus = useMemo<CoopStatus>(() => {
    const list = Object.values(statuses);
    const first = list.find((st) => st.mode === "host") ?? list[0];
    return first ? { ...first, connectedPeers: list.reduce((n, st) => n + st.connectedPeers, 0) } : IDLE_COOP;
  }, [statuses]);

  const activeInstance = useMemo(
    () =>
      instances.find((i) => i.id === activeInstanceId) ?? instances[0] ?? null,
    [instances, activeInstanceId]
  );

  const activeAccount = useMemo(() => {
    if (accounts.length === 0) return null;
    return (
      accounts.find((a) => a.id === config?.activeAccountId) ?? accounts[0]
    );
  }, [accounts, config?.activeAccountId]);

  const runningInstance = useMemo(
    () => instances.find((i) => i.isRunning),
    [instances]
  );

  const modHelper = useRef<ModHelperHandle>(null);
  useMySkin(activeAccount?.username, activeAccount?.skinDataUrl || activeAccount?.skinUrl);
  const reportCoop = useCallback((error: string) => notify(error, "error"), [notify]);
  const [online, setOnline] = useOnline(!splashVisible, activeAccount?.username ?? "Player", applyStatus, reportCoop);
  const roomKeys = online
    ? [...new Set([...hosted().map((r) => r.key), ...invitations().map((i) => i.key), ...Object.keys(statuses)])]
        .filter((key): key is string => !!key && !blocked.has(key))
    : [];

  const handleLaunch = useCallback(
    async (inst: Instance, server?: string, mode?: string) => {
      if (!activeAccount) {
        setActivePage("accounts");
        notify(t.accounts.noAccountHint, "error");
        return;
      }
      if ((!mode || mode === "resume") && modHelper.current && !(await modHelper.current.precheck(inst))) return;
      setPreparingId(inst.id);
      try {
        if (mode !== "repair") setLogs(prev => prev.filter(row => row.instanceId !== inst.id));
        const key = mode === "resume" && proxyRoom(server);
        if (key) {
          const invite = invitations().find(i => i.key === key);
          if (!invite) throw Error(tr("Комната больше недоступна. Запросите новое приглашение."));
          const name = activeAccount.username;
          let session = (await api.coopGetStatuses()).find((st) => st.roomKey === key);
          if (!session) {
            setOnline(true);
            session = await api.coopJoinRoom(invite.code, name);
            applyStatus(session);
          }
          if (session.mode !== "guest" || !session.localPort)
            throw Error(tr("Комната больше недоступна. Запросите новое приглашение."));
          if (currentGuest(session, name)?.pending) {
            setActivePage("coop");
            setPreparingId(null);
            notify(tr("Дождитесь разрешения хозяина и нажмите «Зайти на сервер»"));
            return;
          }
          server = "127.0.0.1:" + session.localPort;
          mode = undefined;
        }
        await api.launchInstance(inst.id, activeAccount.id, server, mode);
        if(mode==="repair"){ setPreparingId(null); notify(tr("Клиент, библиотеки и ресурсы проверены")); }
      } catch (err) {
        window.dispatchEvent(new Event("slate-launch-failed"));
        setPreparingId(null);
        setActiveDownload(null);
        notify(String(err), "error");
      }
    },
    [activeAccount, notify, t.accounts.noAccountHint, tr]
  );

  const handleStop = useCallback(
    async (instanceId: string) => {
      try {
        await api.stopInstance(instanceId);
      } catch (err) {
        notify(String(err), "error");
      }
    },
    [notify]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === "KeyB" && !e.repeat &&
          !(e.target instanceof Element && e.target.closest("input, textarea, [contenteditable=true]"))) {
        e.preventDefault();
        toggleSidebar();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((open) => !open);
        return;
      }
      if (
        e.key === "Enter" &&
        activePage === "instances" && detailId===activeInstance?.id && !e.defaultPrevented &&
        !createModalOpen &&
        !urlImportOpen &&
        !pendingImportFiles &&
        !editingInstance &&
        !paletteOpen &&
        activeInstance &&
        !activeInstance.isRunning &&
        preparingId === null
      ) {
        const tag = (e.target as HTMLElement)?.tagName;
        if (
          tag !== "INPUT" &&
          tag !== "TEXTAREA" &&
          tag !== "SELECT" &&
          tag !== "BUTTON"
        ) {
          e.preventDefault();
          handleLaunch(activeInstance);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activePage,detailId,
    createModalOpen,
    urlImportOpen,
    pendingImportFiles,
    editingInstance,
    paletteOpen,
    activeInstance,
    preparingId,
    handleLaunch,
  ]);

  const handleSelectInstance = async (id: string) => {
    if(id===activeInstanceId)return;
    setActiveInstanceId(id);
    if (config) {
      const updated = { ...config, activeInstanceId: id };
      setConfig(updated);
      await api.saveConfig(updated);
    }
  };

  const transfer = usePackTransfer(async inst => {
    await refreshInstances();
    await handleSelectInstance(inst.id);
    notify(tr("Создана сборка ")+inst.name);
  });

  const handleSelectAccount = async (id: string) => {
    await api.setActiveAccount(id);
    await refreshAccounts();
  };

  const handleSaveConfig = async (next: AppConfig) => {
    const saved = await api.saveConfig(next);
    setConfig(saved);
  };

  const [duplicating, setDuplicating] = useState<Instance | null>(null);
  const handleDuplicate = (inst: Instance) => setDuplicating(inst);

  const handleDelete = async (inst: Instance) => {
    try {
      if(!await askConfirm(tr("Удалить сборку «")+inst.name+tr("» вместе с её файлами?"),tr("Удалить"),true))return;
      await api.deleteInstance(inst.id);
      setDetailId(current=>current===inst.id?null:current);
      await refreshInstances();
    } catch (err) {
      notify(String(err), "error");
    }
  };

  // Started from a desktop shortcut: launch that instance once everything is loaded.
  const [requested, setRequested] = useState<string | null>(null);
  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    const take = async () => {
      const id = await invoke<string | null>("take_launch_request");
      if (id) setRequested(id);
    };
    const off = listenInvites("launch-request", take);
    // Subscribe before draining so a shortcut arriving during startup cannot be lost.
    void off.then(() => { if (!disposed) return take(); }).catch(e => notify(String(e), "error"));
    return () => {
      disposed = true;
      void off.then(stop => stop()).catch(() => {});
    };
  }, [notify]);
  useEffect(() => {
    if (!requested || splashVisible || preparingId) return;
    const found = instances.find(i => i.id === requested);
    setRequested(null);
    if (!found) return;
    setActivePage("instances");
    setDetailId(found.id);
    void handleSelectInstance(found.id);
    if (!found.isRunning) void handleLaunch(found);
  }, [requested, splashVisible, preparingId, instances]);

  const showPlace = useCallback((place: { page: string; detail: string | null }) => {
    morph(place.detail ?? detailId, () => {
      setDetailId(place.detail);
      setActivePage(place.page as NavPage);
    });
    if (place.page === "console") setUnreadErrors(0);
  }, [detailId]);
  const nav = useNavHistory({ page: activePage, detail: detailId }, showPlace,
    mini || paletteOpen || createModalOpen || urlImportOpen || Boolean(editingInstance) || Boolean(pendingImportFiles));

  const handleNavigate = (page: NavPage, instanceId?:string) => {
    morph(page === "instances" ? instanceId ?? detailId : null, () => {
      if(page==="instances")setDetailId(instanceId??null);
      setActivePage(page);
    });
    if (page === "console") setUnreadErrors(0);
  };

  return (
    <Language.Provider value={lang}>
    <div lang={lang} data-mini={mini} className="h-screen w-screen flex flex-col bg-[#141415] text-[#ededed] overflow-hidden border border-[rgba(237,237,237,0.08)]">
      {bootError && createPortal(<div role="alertdialog" aria-modal="true" aria-labelledby="boot-title"
        className="fixed inset-0 z-[10000] grid place-items-center bg-[#141415] text-white">
        <div className="max-w-md p-6 space-y-4">
          <strong id="boot-title">{tr("Не удалось запустить Slate")}</strong>
          <p className="text-sm break-words max-h-40 overflow-auto select-text">{bootError}</p>
          <button autoFocus className="ui-btn-primary" onClick={() => {
            setBootError("");
            retry(n => n + 1);
          }}>{tr("Повторить")}</button>
        </div>
      </div>, document.body)}
      {splashMounted && (
        <SplashScreen
          visible={splashVisible}
          stage={splashStage}
          progress={splashProgress}
          version={appVersion}
        />
      )}

      {!mini && <TitleBar sidebar={sidebar} onToggleSidebar={toggleSidebar} nav={nav}
        t={t}
        activePage={activePage}
        runningInstance={runningInstance}
        coopStatus={coopStatus}
        activeDownload={activeDownload}
        updateInfo={updateInfo}
        onOpenConsole={() => handleNavigate("console")}
        onOpenCoop={() => handleNavigate("coop")}
        onOpenUpdates={() => { setUpdateShortcut(n => n + 1); handleNavigate("settings"); }}
      />}
      {mini && <MiniPlayer items={instances} active={activeInstance} select={handleSelectInstance}
        restore={()=>{setMini(false);void compact(false).catch(e=>notify(String(e),"error"))}}
        start={handleLaunch} stop={handleStop} preparing={preparingId}/>}
      <div className="flex-1 flex min-h-0 overflow-hidden" style={{display:mini?"none":undefined}}>
        <div className="sidebar-shell" data-sidebar={sidebar} inert={sidebar === "hidden"}>
        <Sidebar edit={setEditingInstance} duplicate={handleDuplicate} remove={handleDelete}
          t={t}
          appVersion={appVersion}
          activePage={activePage}
          onNavigate={handleNavigate}
          instances={instances}
          activeInstanceId={activePage==="instances"?detailId:activeInstance?.id??null}
          onSelectInstance={handleSelectInstance}
          accounts={accounts}
          activeAccount={activeAccount}
          onSelectAccount={handleSelectAccount}
          onOpenPalette={() => setPaletteOpen(true)}
          hasRunningInstance={Boolean(runningInstance)}
          coopActive={coopStatus.mode !== "idle"}
          coopPeers={coopStatus.connectedPeers}
          unreadErrors={unreadErrors}
        />
        </div>
        {sidebar === "full" && <SidebarGrip/>}
        <main className="flex-1 min-w-0 bg-[#141415] overflow-hidden relative">
          {!runningInstance&&<Wallpaper/>}<Overlays/>
          {activePage === "instances" && (
            <InstancesView
              key="instances" onReorder={reorder}
              detailId={detailId} onBack={()=>morph(detailId, ()=>setDetailId(null))}
              t={t}
              lang={lang}
              instances={instances}
              activeInstance={activeInstance}
              activeAccount={activeAccount}
              javaRuntimes={javaRuntimes}
              preparingId={preparingId}
              activeDownload={activeDownload}
              onSelectInstance={id=>{morph(id, ()=>setDetailId(id));void handleSelectInstance(id)}}
              onLaunch={handleLaunch}
              onStop={handleStop}
              onOpenCreate={() => setCreateModalOpen(true)}
              onOpenUrlImport={() => setUrlImportOpen(true)}
              onImportFile={handlePickImportFiles}
              onOpenEdit={(inst) => setEditingInstance(inst)}
              onDuplicate={handleDuplicate}
              onDelete={handleDelete}
              onOpenBrowse={() => handleNavigate("browse")}
              onModsChanged={refreshInstances}
            />
          )}

          {activePage === "browse" && (
            <BrowseView
              key="browse"
              t={t}
              lang={lang}
              instances={instances}
              activeInstance={activeInstance}
              onSelectInstance={handleSelectInstance}
              onInstalledMod={(name) => {
                refreshInstances();
                notify(`${t.browse.modInstalledNotice}: ${name}`);
              }}
              onInstalledModpack={(inst) => {
                refreshInstances();
                setActiveInstanceId(inst.id);setDetailId(inst.id);
                setActivePage("instances");
                notify(`${t.browse.modpackInstalledNotice}: ${inst.name}`);
              }}
            />
          )}

          {activePage === "coop" && (
            <CoopView
              key="coop" networks={networks} onNetwork={updateNetwork} online={online} setOnline={setOnline} transfer={transfer}
              instances={instances}
              lang={lang}
              t={t}
              statuses={statuses}
              lanPorts={lanPorts}
              activeInstance={activeInstance}
              playerName={activeAccount?.username ?? "Player"}
              preparing={preparingId !== null}
              refreshed={refreshInstances}
              launch={handleLaunch}
              imported={async inst=>{await refreshInstances();setActiveInstanceId(inst.id);notify(tr("Создана сборка ")+inst.name)}}
              onStatusChanged={applyStatus}
            />
          )}

          {activePage === "accounts" && (
            <AccountsView
              key="accounts"
              t={t}
              accounts={accounts}
              activeAccount={activeAccount}
              onRefresh={refreshAccounts}
              onSelectAccount={handleSelectAccount}
            />
          )}

          {activePage === "console" && (
            <ConsoleView
              key="console" instances={instances} refresh={refreshInstances}
              t={t}
              logs={history.current}
              lastStatus={lastStatus}
              runningInstance={runningInstance}
              onClear={() => setLogs([])}
              onRepair={async id => {
                const instance = instances.find(i => i.id === id);
                if (instance && !preparingId && !instance.isRunning) await handleLaunch(instance, undefined, "repair");
              }}
              onSettings={(id) => setEditingInstance(instances.find((i) => i.id === id) ?? null)}
              onSafeLaunch={(id) => { const i = instances.find((x) => x.id === id); if (i) handleLaunch(i, undefined, "safe"); }}
              onFindMod={(id) => modHelper.current?.start(id)}
              onOpenReports={(id) => api.openFolder("crash:" + id)}
            />
          )}

          {activePage === "settings" && config && (
            <SettingsView
              instances={instances}
              key={"settings-" + updateShortcut}
              t={t}
              config={{ ...config, language: lang }}
              appVersion={appVersion}
              systemInfo={systemInfo}
              javaRuntimes={javaRuntimes}
              updateInfo={updateInfo}
              checkingUpdates={checkingUpdates}
              onCheckUpdates={() => checkUpdates(false)}
              onSaveConfig={handleSaveConfig}
              onRefreshJava={refreshJava}
            />
          )}

        </main>
      </div>

      {invite&&<aside role="status" className="fixed top-14 right-6 z-40 text-[13px] flex gap-3 p-4 bg-[#19191b] rounded-xl border border-white/10 shadow-xl animate-toast-in">
        {invite.name} {tr("приглашает в мир")}
        <button className="text-[var(--accent)] cursor-pointer" onClick={()=>{
          sessionStorage.setItem("slate.invitation",JSON.stringify(invite));
          setActivePage("coop");window.dispatchEvent(new Event("slate-invitation"));setInvite(undefined);
          if(mini){setMini(false);void compact(false)}
        }}>{tr("Принять")}</button>
        <button onClick={()=>setInvite(undefined)}>{tr("Отклонить")}</button>
      </aside>}
      <div className="fixed bottom-5 right-6 z-40 flex flex-col gap-2 items-end pointer-events-none" aria-live="polite">
        {batches.map(id=><BatchControl key={id} taskId={id}/>)}
        <Downloads/>
        {notices.slice(mini?-1:-3).map(notice=><div key={notice.id} role="status"
          className="pointer-events-auto flex items-center gap-3 max-w-[390px] px-4 py-3 bg-[#19191b] rounded-xl border border-white/10 shadow-xl animate-toast-in text-[13px]">
          {notice.tone==="error"?<CircleAlert className="text-red-300 shrink-0" size={17}/>:<CircleCheck className="text-[var(--accent)] shrink-0" size={17}/>}
          <span className="break-words max-h-28 overflow-auto">{notice.text}</span>
          <button aria-label={tr("Закрыть")} className="cursor-pointer text-white/50 hover:text-white" onClick={()=>setNotices(prev=>prev.filter(n=>n.id!==notice.id))}><X size={14}/></button>
        </div>)}
      </div>

      {/* Drag-and-Drop Overlay */}
      <DragDropOverlay
        t={t}
        visible={dragActive}
        activeInstance={droppingPack ? null : activeInstance}
        fileCount={dragCount}
      />

      {/* Modals */}
      {createModalOpen && (
        <CreateInstanceModal
          t={t}
          defaultMemoryMb={config?.defaultMemoryMb ?? 4096}
          maxMemoryMb={systemInfo?.totalMemoryMb ?? 16384}
          onClose={() => setCreateModalOpen(false)}
          onCreated={(created) => {
            setCreateModalOpen(false);
            refreshInstances();
            setActiveInstanceId(created.id);setDetailId(created.id);setActivePage("instances");
          }}
        />
      )}

      {urlImportOpen && (
        <UrlImportModal
          t={t}
          instances={instances}
          activeInstance={activeInstance}
          onClose={() => setUrlImportOpen(false)}
          onImported={async (res) => {
            setUrlImportOpen(false);
            await handleImportCompleted(res);
          }}
        />
      )}

      {pendingImportFiles && (
        <ImportReviewModal
          t={t}
          files={pendingImportFiles}
          instances={instances}
          activeInstance={activeInstance}
          onClose={() => setPendingImportFiles(null)}
          onCompleted={async (res) => {
            setPendingImportFiles(null);
            await handleImportCompleted(res);
          }}
        />
      )}

      {duplicating && <DuplicateDialog instance={duplicating} notify={notify} close={() => setDuplicating(null)}
        done={async copy => { await refreshInstances(); setActiveInstanceId(copy.id); setDetailId(null); }} />}

      {/* Outside <main>: networks keep working on every page. */}
      {Object.entries(statuses).map(([key, st]) => (
        <RoomEffects key={"room:" + key} status={st} lanPorts={lanPorts} report={reportCoop} tr={tr} />
      ))}
      {roomKeys.map((key) => (
        <NetworkPresence key={"net:" + key} roomKey={key} report={reportCoop} update={updateNetwork}
          pending={statuses[key]?.mode === "guest" && !!currentGuest(statuses[key], activeAccount?.username ?? "Player")?.pending} />
      ))}
      <ConfirmHost />
      <LaunchStages instances={instances} />
      <ModHelper ref={modHelper} instances={instances} launch={handleLaunch} notify={notify} />

      {editingInstance && (
        <EditInstanceModal
          t={t}
          instance={editingInstance}
          javaRuntimes={javaRuntimes}
          onRefreshJava={refreshJava}
          maxMemoryMb={systemInfo?.totalMemoryMb ?? 16384}
          onClose={() => setEditingInstance(null)}
          onSaved={() => {
            setEditingInstance(null);
            refreshInstances();
          }}
          onIconChanged={() => {
            refreshInstances();
          }}
          onDeleted={() => {
            setEditingInstance(null);
            refreshInstances();
          }}
        />
      )}

      {paletteOpen && (
        <CommandPalette
          t={t}
          instances={instances}
          onClose={() => setPaletteOpen(false)}
          onNavigate={handleNavigate}
          onSelectInstance={handleSelectInstance}
          onLaunchInstance={handleLaunch}
          onCreateInstance={() => setCreateModalOpen(true)}
          onOpenUrlImport={() => setUrlImportOpen(true)}
          onImportFile={handlePickImportFiles}
        />
      )}
    </div>
    </Language.Provider>
  );
};

export default App;
