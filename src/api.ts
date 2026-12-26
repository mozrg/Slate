import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { openUrl } from "@tauri-apps/plugin-opener";
import type {
  AppConfig,
  ContentKind,
  DeviceCodePrompt,
  DownloadProgressEvent,
  GameLogEvent,
  GameStatusEvent,
  ImportResult,
  InstalledMod,
  Instance,
  JavaRuntime,
  LoaderVersionOption,
  MinecraftVersionSummary,
  ModInstallResult,
  ModLoader,
  ModSearchResponse,
  ModSource,
  ModVersionFile,
  PublicAccount,
  SystemInfo,
  UpdateInfo,
  UrlInspectResult,
} from "./types";

export const isTauri = (): boolean =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

// Browser-only preview state so visual UI inspection works cleanly outside Tauri
const previewState = {
  config: {
    language: "ru",
    defaultMemoryMb: 4096,
    maxConcurrentDownloads: 24,
    closeOnLaunch: false,
    defaultJvmArgs: "-XX:+UseG1GC -XX:+UnlockExperimentalVMOptions -XX:MaxGCPauseMillis=50",
    defaultJavaPath: null,
    curseforgeApiKey: "",
    microsoftClientId: "",
    activeAccountId: "acc-1",
    activeInstanceId: "inst-1",
    dataDir: "C:\\Users\\Miver\\AppData\\Roaming\\SlateLauncher",
  } as AppConfig,
  accounts: [
    {
      id: "acc-1",
      username: "Miver",
      uuid: "8f3c2a10-4b91-3e27-9a44-1f0d8c6e2b15",
      kind: "offline",
      skinUrl: null,
      createdAt: 1735200000,
    },
  ] as PublicAccount[],
  instances: [
    {
      id: "inst-1",
      name: "Deepslate Fabric",
      mcVersion: "1.21.4",
      loader: "fabric",
      loaderVersion: "0.16.10",
      memoryMb: 4096,
      javaPath: null,
      jvmArgs: "-XX:+UseG1GC -XX:MaxGCPauseMillis=50",
      windowWidth: 1280,
      windowHeight: 720,
      createdAt: 1735100000,
      lastPlayed: 1735230000,
      playTimeSecs: 51840,
      modCount: 6,
      isRunning: false,
    },
    {
      id: "inst-2",
      name: "Create NeoForge",
      mcVersion: "1.21.1",
      loader: "neoforge",
      loaderVersion: "21.1.119",
      memoryMb: 6144,
      javaPath: null,
      jvmArgs: "-XX:+UseG1GC",
      windowWidth: 1280,
      windowHeight: 720,
      createdAt: 1734900000,
      lastPlayed: 1735140000,
      playTimeSecs: 19440,
      modCount: 14,
      isRunning: false,
    },
    {
      id: "inst-3",
      name: "Vanilla 1.21.4",
      mcVersion: "1.21.4",
      loader: "vanilla",
      loaderVersion: null,
      memoryMb: 2048,
      javaPath: null,
      jvmArgs: "",
      windowWidth: 1280,
      windowHeight: 720,
      createdAt: 1734700000,
      lastPlayed: null,
      playTimeSecs: 0,
      modCount: 0,
      isRunning: false,
    },
  ] as Instance[],
  installedMods: [
    {
      fileName: "sodium-fabric-0.6.5+mc1.21.4.jar",
      name: "Sodium",
      version: "0.6.5",
      author: "jellysquid3",
      iconUrl: null,
      source: "modrinth",
      projectId: "AANobbMI",
      enabled: true,
      sizeBytes: 1245184,
      contentKind: "mod",
    },
    {
      fileName: "lithium-fabric-0.14.7+mc1.21.4.jar",
      name: "Lithium",
      version: "0.14.7",
      author: "jellysquid3",
      iconUrl: null,
      source: "modrinth",
      projectId: "gvQqBUqZ",
      enabled: true,
      sizeBytes: 712490,
      contentKind: "mod",
    },
    {
      fileName: "iris-fabric-1.8.5+mc1.21.4.jar",
      name: "Iris Shaders",
      version: "1.8.5",
      author: "coderbot",
      iconUrl: null,
      source: "modrinth",
      projectId: "YL57xq9U",
      enabled: true,
      sizeBytes: 2498210,
      contentKind: "mod",
    },
    {
      fileName: "fabric-api-0.115.0+1.21.4.jar",
      name: "Fabric API",
      version: "0.115.0",
      author: "modmuss50",
      iconUrl: null,
      source: "modrinth",
      projectId: "P7dR8mSH",
      enabled: true,
      sizeBytes: 2150400,
      contentKind: "mod",
    },
    {
      fileName: "modmenu-13.0.1.jar",
      name: "Mod Menu",
      version: "13.0.1",
      author: "Prospector",
      iconUrl: null,
      source: "modrinth",
      projectId: "mOgUt4GM",
      enabled: true,
      sizeBytes: 245120,
      contentKind: "mod",
    },
    {
      fileName: "ferritecore-7.1.1-fabric.jar.disabled",
      name: "FerriteCore",
      version: "7.1.1",
      author: "malte0811",
      iconUrl: null,
      source: "modrinth",
      projectId: "uXXizFIs",
      enabled: false,
      sizeBytes: 128400,
      contentKind: "mod",
    },
  ] as InstalledMod[],
};

export const api = {
  async getSystemInfo(): Promise<SystemInfo> {
    if (!isTauri()) {
      return {
        totalMemoryMb: 32768,
        availableMemoryMb: 21504,
        cpuCount: 16,
        os: "windows",
        dataDir: previewState.config.dataDir,
        dotMinecraftExists: true,
        dotMinecraftPath: "C:\\Users\\Miver\\AppData\\Roaming\\.minecraft",
      };
    }
    return invoke("get_system_info");
  },

  async getConfig(): Promise<AppConfig> {
    if (!isTauri()) return { ...previewState.config };
    return invoke("get_config");
  },

  async saveConfig(config: AppConfig): Promise<AppConfig> {
    if (!isTauri()) {
      previewState.config = { ...config };
      return { ...previewState.config };
    }
    return invoke("save_config", { config });
  },

  async listAccounts(): Promise<PublicAccount[]> {
    if (!isTauri()) return [...previewState.accounts];
    return invoke("list_accounts");
  },

  async addOfflineAccount(username: string): Promise<PublicAccount> {
    if (!isTauri()) {
      const acc: PublicAccount = {
        id: `acc-${Date.now()}`,
        username: username.trim(),
        uuid: "a1b2c3d4-0000-3000-8000-000000000001",
        kind: "offline",
        skinUrl: null,
        createdAt: Math.floor(Date.now() / 1000),
      };
      previewState.accounts.push(acc);
      previewState.config.activeAccountId = acc.id;
      return acc;
    }
    return invoke("add_offline_account", { username });
  },

  async removeAccount(accountId: string): Promise<void> {
    if (!isTauri()) {
      previewState.accounts = previewState.accounts.filter((a) => a.id !== accountId);
      return;
    }
    return invoke("remove_account", { accountId });
  },

  async setActiveAccount(accountId: string): Promise<void> {
    if (!isTauri()) {
      previewState.config.activeAccountId = accountId;
      return;
    }
    return invoke("set_active_account", { accountId });
  },

  async loginMicrosoftWebview(): Promise<PublicAccount> {
    if (!isTauri()) {
      throw new Error("Microsoft WebView login requires desktop app");
    }
    return invoke("login_microsoft_webview");
  },

  async startMicrosoftLogin(): Promise<DeviceCodePrompt> {
    return invoke("start_microsoft_login");
  },

  async pollMicrosoftLogin(deviceCode: string): Promise<PublicAccount | null> {
    return invoke("poll_microsoft_login", { deviceCode });
  },

  async listInstances(): Promise<Instance[]> {
    if (!isTauri()) return [...previewState.instances];
    return invoke("list_instances");
  },

  async createInstance(req: {
    name: string;
    mcVersion: string;
    loader: ModLoader;
    loaderVersion: string | null;
    memoryMb?: number;
  }): Promise<Instance> {
    if (!isTauri()) {
      const inst: Instance = {
        id: `inst-${Date.now()}`,
        name: req.name,
        mcVersion: req.mcVersion,
        loader: req.loader,
        loaderVersion: req.loaderVersion,
        memoryMb: req.memoryMb ?? 4096,
        javaPath: null,
        jvmArgs: "",
        windowWidth: 1280,
        windowHeight: 720,
        createdAt: Math.floor(Date.now() / 1000),
        lastPlayed: null,
        playTimeSecs: 0,
        modCount: 0,
        isRunning: false,
      };
      previewState.instances.unshift(inst);
      return inst;
    }
    return invoke("create_instance", { req });
  },

  async updateInstance(req: {
    id: string;
    name: string;
    memoryMb: number;
    javaPath: string | null;
    jvmArgs: string;
    windowWidth: number;
    windowHeight: number;
  }): Promise<Instance> {
    if (!isTauri()) {
      const idx = previewState.instances.findIndex((i) => i.id === req.id);
      if (idx >= 0) {
        previewState.instances[idx] = { ...previewState.instances[idx], ...req };
        return previewState.instances[idx];
      }
      throw new Error("Instance not found");
    }
    return invoke("update_instance", { req });
  },

  async deleteInstance(instanceId: string): Promise<void> {
    if (!isTauri()) {
      previewState.instances = previewState.instances.filter((i) => i.id !== instanceId);
      return;
    }
    return invoke("delete_instance", { instanceId });
  },

  async duplicateInstance(instanceId: string, newName: string): Promise<Instance> {
    if (!isTauri()) {
      const orig = previewState.instances.find((i) => i.id === instanceId);
      if (!orig) throw new Error("Not found");
      const copy = { ...orig, id: `inst-${Date.now()}`, name: newName };
      previewState.instances.unshift(copy);
      return copy;
    }
    return invoke("duplicate_instance", { instanceId, newName });
  },

  async openFolder(target: string): Promise<void> {
    if (!isTauri()) return;
    return invoke("open_folder", { target });
  },

  async listMinecraftVersions(includeSnapshots: boolean): Promise<MinecraftVersionSummary[]> {
    if (!isTauri()) {
      return [
        { id: "1.21.4", versionType: "release", releaseTime: "2024-12-03", url: "" },
        { id: "1.21.1", versionType: "release", releaseTime: "2024-08-08", url: "" },
        { id: "1.20.4", versionType: "release", releaseTime: "2023-12-07", url: "" },
        { id: "1.20.1", versionType: "release", releaseTime: "2023-06-12", url: "" },
        { id: "1.19.4", versionType: "release", releaseTime: "2023-03-14", url: "" },
        { id: "1.16.5", versionType: "release", releaseTime: "2021-01-15", url: "" },
        { id: "1.12.2", versionType: "release", releaseTime: "2017-09-18", url: "" },
      ];
    }
    return invoke("list_minecraft_versions", { includeSnapshots });
  },

  async listLoaderVersions(loader: ModLoader, mcVersion: string): Promise<LoaderVersionOption[]> {
    if (!isTauri()) {
      if (loader === "vanilla") return [];
      return [
        { version: "0.16.10", stable: true },
        { version: "0.16.9", stable: true },
      ];
    }
    return invoke("list_loader_versions", { loader, mcVersion });
  },

  async detectJavaRuntimes(): Promise<JavaRuntime[]> {
    if (!isTauri()) {
      return [
        {
          path: "C:\\Program Files\\Eclipse Adoptium\\jdk-21.0.11.10-hotspot\\bin\\javaw.exe",
          version: "21.0.11",
          majorVersion: 21,
          vendor: "Eclipse Temurin",
          arch: "x64",
          isManaged: false,
        },
        {
          path: "C:\\Program Files\\Java\\jre1.8.0_511\\bin\\javaw.exe",
          version: "1.8.0_511",
          majorVersion: 8,
          vendor: "Oracle Java",
          arch: "x64",
          isManaged: false,
        },
      ];
    }
    return invoke("detect_java_runtimes");
  },

  async downloadJavaRuntime(major: number): Promise<JavaRuntime> {
    return invoke("download_java_runtime", { major });
  },

  async launchInstance(instanceId: string, accountId?: string): Promise<number> {
    if (!isTauri()) return 14820;
    return invoke("launch_instance", { instanceId, accountId: accountId ?? null });
  },

  async stopInstance(instanceId: string): Promise<void> {
    if (!isTauri()) return;
    return invoke("stop_instance", { instanceId });
  },

  async searchMods(params: {
    source: ModSource;
    query: string;
    contentKind: ContentKind;
    mcVersion?: string | null;
    loader?: ModLoader | null;
    sort: string;
    offset: number;
    limit: number;
  }): Promise<ModSearchResponse> {
    if (!isTauri()) {
      if (params.source === "curseforge" && !previewState.config.curseforgeApiKey) {
        throw new Error("CURSEFORGE_KEY_REQUIRED");
      }
      // Browser preview: query live Modrinth API directly!
      const facets: string[][] = [[`project_type:${params.contentKind}`]];
      if (params.mcVersion) facets.push([`versions:${params.mcVersion}`]);
      if (params.loader && params.loader !== "vanilla" && params.contentKind === "mod") {
        facets.push([`categories:${params.loader}`]);
      }
      const res = await fetch(
        `https://api.modrinth.com/v2/search?query=${encodeURIComponent(params.query)}&facets=${encodeURIComponent(JSON.stringify(facets))}&index=${params.sort}&offset=${params.offset}&limit=${params.limit}`
      );
      const data = await res.json();
      return {
        items: (data.hits || []).map((h: Record<string, unknown>) => ({
          id: String(h.project_id),
          slug: String(h.slug),
          title: String(h.title),
          description: String(h.description || ""),
          author: String(h.author || ""),
          iconUrl: (h.icon_url as string) || null,
          downloads: Number(h.downloads || 0),
          updatedAt: String(h.date_modified || ""),
          categories: (h.categories as string[]) || [],
          source: "modrinth",
          contentKind: params.contentKind,
          websiteUrl: `https://modrinth.com/${params.contentKind}/${h.slug}`,
          gallery: (h.gallery as string[]) || [],
        })),
        totalHits: Number(data.total_hits || 0),
        offset: Number(data.offset || 0),
        limit: Number(data.limit || params.limit),
      };
    }
    return invoke("search_mods", {
      source: params.source,
      query: params.query,
      contentKind: params.contentKind,
      mcVersion: params.mcVersion ?? null,
      loader: params.loader ?? null,
      sort: params.sort,
      offset: params.offset,
      limit: params.limit,
    });
  },

  async getModVersions(params: {
    source: ModSource;
    projectId: string;
    mcVersion?: string | null;
    loader?: ModLoader | null;
  }): Promise<ModVersionFile[]> {
    if (!isTauri()) return [];
    return invoke("get_mod_versions", {
      source: params.source,
      projectId: params.projectId,
      mcVersion: params.mcVersion ?? null,
      loader: params.loader ?? null,
    });
  },

  async installMod(params: {
    source: ModSource;
    instanceId: string;
    projectId: string;
    versionId?: string | null;
    contentKind: ContentKind;
    titleHint?: string | null;
    authorHint?: string | null;
    iconHint?: string | null;
  }): Promise<ModInstallResult> {
    if (!isTauri()) {
      return { installedFiles: ["example.jar"], dependenciesInstalled: 0 };
    }
    return invoke("install_mod", {
      source: params.source,
      instanceId: params.instanceId,
      projectId: params.projectId,
      versionId: params.versionId ?? null,
      contentKind: params.contentKind,
      titleHint: params.titleHint ?? null,
      authorHint: params.authorHint ?? null,
      iconHint: params.iconHint ?? null,
    });
  },

  async installModpack(projectId: string, versionId?: string | null): Promise<Instance> {
    return invoke("install_modpack", { projectId, versionId: versionId ?? null });
  },

  async listInstalledContent(
    instanceId: string,
    contentKind: ContentKind
  ): Promise<InstalledMod[]> {
    if (!isTauri()) {
      return contentKind === "mod" ? [...previewState.installedMods] : [];
    }
    return invoke("list_installed_content", { instanceId, contentKind });
  },

  async toggleInstalledContent(
    instanceId: string,
    contentKind: ContentKind,
    fileName: string
  ): Promise<string> {
    if (!isTauri()) {
      const m = previewState.installedMods.find((x) => x.fileName === fileName);
      if (m) m.enabled = !m.enabled;
      return fileName;
    }
    return invoke("toggle_installed_content", { instanceId, contentKind, fileName });
  },

  async deleteInstalledContent(
    instanceId: string,
    contentKind: ContentKind,
    fileName: string
  ): Promise<void> {
    if (!isTauri()) {
      previewState.installedMods = previewState.installedMods.filter(
        (x) => x.fileName !== fileName
      );
      return;
    }
    return invoke("delete_installed_content", { instanceId, contentKind, fileName });
  },

  async importLocalFiles(params: {
    instanceId?: string | null;
    paths: string[];
    preferredKind?: ContentKind | null;
  }): Promise<ImportResult> {
    if (!isTauri()) {
      return {
        imported: params.paths.map((p) => ({
          fileName: p.split(/[\\/]/).pop() || p,
          detectedKind: p.endsWith(".mrpack") ? "modpack" : p.endsWith(".jar") ? "mod" : "resourcepack",
          targetInstanceId: params.instanceId ?? null,
          message: p,
        })),
        createdInstance: null,
      };
    }
    return invoke("import_local_files", {
      instanceId: params.instanceId ?? null,
      paths: params.paths,
      preferredKind: params.preferredKind ?? null,
    });
  },

  async inspectUrlSource(url: string): Promise<UrlInspectResult> {
    if (!isTauri()) {
      const ghMatch = url.match(/github\.com\/([^/]+)\/([^/?#]+)/);
      if (ghMatch) {
        const res = await fetch(`https://api.github.com/repos/${ghMatch[1]}/${ghMatch[2]}/releases/latest`);
        const rel = await res.json();
        const assets = (rel.assets || [])
          .filter((a: { name: string }) => /\.(jar|mrpack|zip)$/i.test(a.name))
          .map((a: { name: string; browser_download_url: string; size: number }) => ({
            name: a.name,
            downloadUrl: a.browser_download_url,
            size: a.size,
            recommended: !/sources|javadoc|dev/i.test(a.name),
            detectedKind: a.name.endsWith(".mrpack") ? "modpack" : a.name.endsWith(".jar") ? "mod" : "resourcepack",
          }));
        return {
          provider: "github",
          title: rel.name || `${ghMatch[1]}/${ghMatch[2]}`,
          subtitle: `${ghMatch[1]}/${ghMatch[2]} · ${rel.tag_name}`,
          version: rel.tag_name,
          projectId: null,
          contentKind: assets[0]?.detectedKind || "mod",
          assets,
        };
      }
      throw new Error("Paste a GitHub release, Modrinth or direct file URL");
    }
    return invoke("inspect_url_source", { url });
  },

  async installFromUrl(params: {
    instanceId?: string | null;
    url: string;
    assetUrl?: string | null;
    preferredKind?: ContentKind | null;
  }): Promise<ImportResult> {
    if (!isTauri()) {
      return {
        imported: [
          {
            fileName: "imported.jar",
            detectedKind: "mod",
            targetInstanceId: params.instanceId ?? null,
            message: "Imported from URL",
          },
        ],
        createdInstance: null,
      };
    }
    return invoke("install_from_url", {
      instanceId: params.instanceId ?? null,
      url: params.url,
      assetUrl: params.assetUrl ?? null,
      preferredKind: params.preferredKind ?? null,
    });
  },

  async getAppVersion(): Promise<string> {
    if (!isTauri()) return "0.2.0";
    return invoke("get_app_version");
  },

  async checkForUpdates(): Promise<UpdateInfo> {
    if (!isTauri()) {
      return {
        currentVersion: "0.2.0",
        latestVersion: "0.2.0",
        hasUpdate: false,
        releaseName: "Slate 0.2.0",
        releaseNotes: "",
        releaseUrl: "https://github.com/mozrg/Slate/releases",
        publishedAt: "",
        downloadUrl: null,
        assetName: null,
        assetSize: 0,
      };
    }
    return invoke("check_for_updates");
  },

  async downloadAndInstallUpdate(params: {
    downloadUrl: string;
    assetName: string;
    expectedSize: number;
  }): Promise<void> {
    return invoke("download_and_install_update", params);
  },

  async onDragDrop(cb: (event: { type: "enter" | "over" | "drop" | "leave"; paths?: string[] }) => void): Promise<UnlistenFn> {
    if (!isTauri()) return () => {};
    return getCurrentWindow().onDragDropEvent((e) => {
      const payload = e.payload;
      if (payload.type === "enter") {
        cb({ type: "enter", paths: payload.paths });
      } else if (payload.type === "over") {
        cb({ type: "over" });
      } else if (payload.type === "drop") {
        cb({ type: "drop", paths: payload.paths });
      } else {
        cb({ type: "leave" });
      }
    });
  },

  async openExternal(url: string): Promise<void> {
    if (!isTauri()) {
      window.open(url, "_blank", "noopener,noreferrer");
      return;
    }
    await openUrl(url);
  },

  async onDownloadProgress(
    cb: (event: DownloadProgressEvent) => void
  ): Promise<UnlistenFn> {
    if (!isTauri()) return () => {};
    return listen<DownloadProgressEvent>("download-progress", (e) => cb(e.payload));
  },

  async onGameLog(cb: (event: GameLogEvent) => void): Promise<UnlistenFn> {
    if (!isTauri()) return () => {};
    return listen<GameLogEvent>("game-log", (e) => cb(e.payload));
  },

  async onGameStatus(cb: (event: GameStatusEvent) => void): Promise<UnlistenFn> {
    if (!isTauri()) return () => {};
    return listen<GameStatusEvent>("game-status", (e) => cb(e.payload));
  },

  window: {
    minimize: () => (isTauri() ? getCurrentWindow().minimize() : Promise.resolve()),
    toggleMaximize: () =>
      isTauri() ? getCurrentWindow().toggleMaximize() : Promise.resolve(),
    close: () => (isTauri() ? getCurrentWindow().close() : Promise.resolve()),
  },
};
