import { version as appVersion } from "../package.json";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { openUrl } from "@tauri-apps/plugin-opener";
import type {
  AppConfig,
  ContentKind,
  CoopStatus,
  DownloadProgressEvent,
  GameLogEvent,
  GameStatusEvent,
  ImportResult,
  InspectedFile,
  InstalledMod,
  Instance,
  JavaRuntime,
  LanPortEvent,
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

const previewState = {
  config: {
    language: "ru",
    defaultMemoryMb: 4096,
    maxConcurrentDownloads: 24,
    closeOnLaunch: false,
    defaultJvmArgs: "-XX:+UseG1GC -XX:+UnlockExperimentalVMOptions -XX:MaxGCPauseMillis=50",
    defaultJavaPath: null,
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
      skinModel: "classic",
      skinDataUrl: null,
      capeDataUrl: null,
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
      accentColor: "#4cc38a",
      iconPath: null,
      iconDataUrl: null,
      notes: "Survival & performance shaders",
      modCount: 6,
      isRunning: false,
    },
    {
      id: "inst-2",
      name: "ARACHNID Forge 1.20.1",
      mcVersion: "1.20.1",
      loader: "forge",
      loaderVersion: "47.3.12",
      memoryMb: 6144,
      javaPath: null,
      jvmArgs: "-XX:+UseG1GC",
      windowWidth: 1280,
      windowHeight: 720,
      createdAt: 1734900000,
      lastPlayed: 1735140000,
      playTimeSecs: 19440,
      accentColor: "#d98a5b",
      iconPath: null,
      iconDataUrl: null,
      notes: "Horror co-op pack",
      modCount: 20,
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
  ] as InstalledMod[],
  coop: {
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
  } as CoopStatus,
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

  async pickImportFiles(): Promise<string[]> {
    if (!isTauri()) return [];
    return invoke("pick_import_files");
  },

  async pickPngFile(): Promise<string | null> {
    if (!isTauri()) return null;
    return invoke("pick_png_file");
  },

  async pickImageFile(): Promise<string | null> {
    if (!isTauri()) return null;
    return invoke("pick_image_file");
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
        skinModel: "classic",
        skinDataUrl: null,
        capeDataUrl: null,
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
    return invoke("login_microsoft_webview");
  },

  async setAccountSkinFile(
    accountId: string,
    filePath: string,
    model: string
  ): Promise<PublicAccount> {
    return invoke("set_account_skin_file", { accountId, filePath, model });
  },

  async setAccountSkinUsername(
    accountId: string,
    targetUsername: string
  ): Promise<PublicAccount> {
    return invoke("set_account_skin_username", { accountId, targetUsername });
  },

  async setAccountSkinModel(accountId: string, model: string): Promise<PublicAccount> {
    if (!isTauri()) {
      const acc = previewState.accounts.find((a) => a.id === accountId);
      if (acc) acc.skinModel = model;
      return acc!;
    }
    return invoke("set_account_skin_model", { accountId, model });
  },

  async setAccountCapeFile(accountId: string, filePath: string): Promise<PublicAccount> {
    return invoke("set_account_cape_file", { accountId, filePath });
  },

  async clearAccountCosmetics(
    accountId: string,
    clearSkin: boolean,
    clearCape: boolean
  ): Promise<PublicAccount> {
    if (!isTauri()) {
      const acc = previewState.accounts.find((a) => a.id === accountId)!;
      if (clearSkin) acc.skinDataUrl = null;
      if (clearCape) acc.capeDataUrl = null;
      return acc;
    }
    return invoke("clear_account_cosmetics", { accountId, clearSkin, clearCape });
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
    accentColor?: string | null;
    notes?: string;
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
        accentColor: req.accentColor ?? null,
        iconPath: null,
        iconDataUrl: null,
        notes: req.notes ?? "",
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
    accentColor: string | null;
    notes: string;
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

  async setInstanceIcon(instanceId: string, filePath: string | null): Promise<Instance> {
    return invoke("set_instance_icon", { instanceId, filePath });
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
      const orig = previewState.instances.find((i) => i.id === instanceId)!;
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
      ];
    }
    return invoke("list_minecraft_versions", { includeSnapshots });
  },

  async listLoaderVersions(loader: ModLoader, mcVersion: string): Promise<LoaderVersionOption[]> {
    if (!isTauri()) {
      if (loader === "vanilla") return [];
      return [
        { version: "47.3.12", stable: true },
        { version: "47.3.11", stable: false },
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
      ];
    }
    return invoke("detect_java_runtimes");
  },

  async downloadJavaRuntime(major: number): Promise<JavaRuntime> {
    return invoke("download_java_runtime", { major });
  },

  async launchInstance(instanceId: string, accountId?: string, server?: string, mode?: string): Promise<number> {
    if (!isTauri()) return 14820;
    return invoke("launch_instance", { instanceId, server, mode, accountId: accountId ?? null });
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
      if (params.source === "curseforge") throw new Error("CurseForge доступен в приложении Slate");
      if (params.source === "github") {
        const q = `${params.query || ""} minecraft ${params.contentKind}`.trim();
        const res = await fetch(
          `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=stars&per_page=15`
        );
        const data = await res.json();
        return {
          items: (data.items || []).map((r: Record<string, unknown>) => ({
            id: String(r.full_name),
            slug: String(r.name),
            title: String(r.name),
            description: String(r.description || ""),
            author: String((r.owner as { login?: string })?.login || ""),
            iconUrl: ((r.owner as { avatar_url?: string })?.avatar_url) || null,
            downloads: Number(r.stargazers_count || 0),
            updatedAt: String(r.pushed_at || ""),
            categories: ((r.topics as string[]) || []).slice(0, 4),
            source: "github",
            contentKind: params.contentKind,
            websiteUrl: String(r.html_url || ""),
            gallery: [],
          })),
          totalHits: Number(data.total_count || 0),
          offset: 0,
          limit: 15,
        };
      }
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
      return contentKind === "mod" ? previewState.installedMods.map(item => ({ ...item })) : [];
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
      if (!m) throw new Error(fileName);
      m.enabled = !m.enabled;
      m.fileName = m.enabled ? fileName.replace(/\.disabled$/, "") : fileName + ".disabled";
      return m.fileName;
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

  async inspectLocalFiles(paths: string[]): Promise<InspectedFile[]> {
    if (!isTauri()) {
      return paths.map((p) => ({
        path: p,
        fileName: p.split(/[\\/]/).pop() || p,
        sizeBytes: 120_000_000,
        detectedKind: "folder_modpack",
        isModpack: true,
        suggestedName: "ARACHNID Forge 1.20.1 Full",
        suggestedMcVersion: "1.20.1",
        suggestedLoader: "forge",
        suggestedLoaderVersion: null,
        modCount: 20,
        configCount: 4,
        resourcepackCount: 0,
        shaderCount: 0,
        hasOptions: true,
        totalEntries: 27,
        sampleEntries: [
          "ARACHNID-2.0.0.jar",
          "oculus-mc1.20.1-1.8.0.jar",
          "embeddium-0.3.31+mc1.20.1.jar",
        ],
      }));
    }
    return invoke("inspect_local_files", { paths });
  },

  async executeImportPlan(req: {
    paths: string[];
    mode: "new_instance" | "into_instance";
    targetInstanceId?: string | null;
    contentKind?: ContentKind | null;
    newInstanceName?: string | null;
    mcVersion?: string | null;
    loader?: ModLoader | null;
    loaderVersion?: string | null;
  }): Promise<ImportResult> {
    if (!isTauri()) {
      return { imported: [], createdInstance: null };
    }
    return invoke("execute_import_plan", {
      req: {
        paths: req.paths,
        mode: req.mode,
        targetInstanceId: req.targetInstanceId ?? null,
        contentKind: req.contentKind ?? null,
        newInstanceName: req.newInstanceName ?? null,
        mcVersion: req.mcVersion ?? null,
        loader: req.loader ?? null,
        loaderVersion: req.loaderVersion ?? null,
      },
    });
  },

  async inspectUrlSource(url: string): Promise<UrlInspectResult> {
    return invoke("inspect_url_source", { url });
  },

  async installFromUrl(params: {
    instanceId?: string | null;
    url: string;
    assetUrl?: string | null;
    mode?: "new_instance" | "into_instance";
    newInstanceName?: string | null;
    mcVersion?: string | null;
    loader?: ModLoader | null;
    loaderVersion?: string | null;
  }): Promise<ImportResult> {
    return invoke("install_from_url", {
      instanceId: params.instanceId ?? null,
      url: params.url,
      assetUrl: params.assetUrl ?? null,
      mode: params.mode ?? null,
      newInstanceName: params.newInstanceName ?? null,
      mcVersion: params.mcVersion ?? null,
      loader: params.loader ?? null,
      loaderVersion: params.loaderVersion ?? null,
    });
  },

  // ── P2P Multiplayer (iroh) ──
  async coopGetStatuses(): Promise<CoopStatus[]> {
    if (!isTauri()) return previewState.coop.mode === "idle" ? [] : [{ ...previewState.coop }];
    return invoke("coop_get_statuses");
  },

  async coopStartHost(targetPort: number, roomName: string, playerName: string, maxPlayers: number, approval: boolean, pack: string | null,roomId?:string): Promise<CoopStatus> {
    if (!isTauri()) {
      previewState.coop = {
        mode: "host",
          roomKey: roomId,
          maxPlayers,
          players: [{ id: 1, name: playerName, host: true, pending: false, joinedAt: Math.floor(Date.now()/1000), ping: null, direct: null }],
        roomName: roomName || "Slate World",
        inviteCode: "SLATE-eyJhZGRyIjoicHJldmlldyIsInJvb21fbmFtZSI6IlNsYXRlIFdvcmxkIn0",
        localPort: null,
        targetPort,
        connectedPeers: 1,
        activeStreams: 1,
        bytesSent: 184200,
        bytesReceived: 92400,
        relayUrl: "https://euc1-1.relay.n0.iroh-canary.iroh.link.",
        lanBroadcasting: false,
      };
      return { ...previewState.coop };
    }
    return invoke("coop_start_host", { targetPort, roomName, playerName, maxPlayers, approval, pack,roomId });
  },

  async coopJoinRoom(inviteCode: string, playerName: string): Promise<CoopStatus> {
    if (!isTauri()) {
      previewState.coop = {
        mode: "guest",
        roomName: "Friend World",
        inviteCode,
        localPort: 54321,
        targetPort: null,
        connectedPeers: 1,
        activeStreams: 0,
        bytesSent: 0,
        bytesReceived: 0,
        relayUrl: "https://euc1-1.relay.n0.iroh-canary.iroh.link.",
        lanBroadcasting: true,
      };
      return { ...previewState.coop };
    }
    return invoke("coop_join_room", { inviteCode, playerName });
  },

  async coopStop(key?: string): Promise<CoopStatus> {
    if (!isTauri()) {
      previewState.coop = {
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
      return { ...previewState.coop };
    }
    await invoke("coop_stop", { key });
    return { ...previewState.coop, mode: "idle", roomKey: key ?? null };
  },

  async getAppVersion(): Promise<string> {
    if (!isTauri()) return appVersion;
    return invoke("get_app_version");
  },

  async checkForUpdates(): Promise<UpdateInfo> {
    if (!isTauri()) {
      return {
        currentVersion: appVersion,
        latestVersion: appVersion,
        hasUpdate: false,
        releaseName: "Slate " + appVersion,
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

  async downloadAndInstallUpdate(version: string): Promise<void> {
    return invoke("download_and_install_update", { version });
  },

  async openExternal(url: string): Promise<void> {
    if (!isTauri()) {
      window.open(url, "_blank", "noopener,noreferrer");
      return;
    }
    await openUrl(url);
  },

  async onDownloadProgress(cb: (event: DownloadProgressEvent) => void): Promise<UnlistenFn> {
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

  async onLanPortDetected(cb: (event: LanPortEvent) => void): Promise<UnlistenFn> {
    if (!isTauri()) return () => {};
    return listen<LanPortEvent>("lan-port-detected", (e) => cb(e.payload));
  },

  async onCoopStatus(cb: (event: CoopStatus) => void): Promise<UnlistenFn> {
    if (!isTauri()) return () => {};
    return listen<CoopStatus>("coop-status", (e) => cb(e.payload));
  },

  async onDragDrop(
    cb: (event: { type: "enter" | "over" | "drop" | "leave"; paths?: string[] }) => void
  ): Promise<UnlistenFn> {
    if (!isTauri()) return () => {};
    return getCurrentWebview().onDragDropEvent((e) => {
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

  window: {
    minimize: () => (isTauri() ? getCurrentWindow().minimize() : Promise.resolve()),
    toggleMaximize: () =>
      isTauri() ? getCurrentWindow().toggleMaximize() : Promise.resolve(),
    close: () => (isTauri() ? getCurrentWindow().close() : Promise.resolve()),
  },
};
