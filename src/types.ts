export type ModLoader = "vanilla" | "fabric" | "quilt" | "forge" | "neoforge";
export type AccountKind = "offline" | "microsoft";
export type ModSource = "modrinth" | "github" | "curseforge" | "local";
export type ContentKind = "mod" | "resourcepack" | "shader" | "modpack";
export type LanguageCode = "ru" | "en" | "uk" | "de";
export type NavPage =
  | "instances"
  | "browse"
  | "coop"
  | "accounts"
  | "console"
  | "settings";

export interface PublicAccount {
  id: string;
  username: string;
  uuid: string;
  kind: AccountKind;
  skinUrl: string | null;
  skinModel: "classic" | "slim" | string;
  skinDataUrl: string | null;
  capeDataUrl: string | null;
  createdAt: number;
}

export interface Instance {
  id: string;
  name: string;
  mcVersion: string;
  loader: ModLoader;
  loaderVersion: string | null;
  memoryMb: number;
  javaPath: string | null;
  jvmArgs: string;
  windowWidth: number;
  windowHeight: number;
  createdAt: number;
  lastPlayed: number | null;
  playTimeSecs: number;
  accentColor: string | null;
  iconPath: string | null;
  iconDataUrl: string | null;
  notes: string;
  modCount: number;
  isRunning: boolean;
}

export interface AppConfig {
  language: LanguageCode;
  defaultMemoryMb: number;
  maxConcurrentDownloads: number;
  closeOnLaunch: boolean;
  defaultJvmArgs: string;
  defaultJavaPath: string | null;
  microsoftClientId: string;
  activeAccountId: string | null;
  activeInstanceId: string | null;
  dataDir: string;
}

export interface SystemInfo {
  totalMemoryMb: number;
  availableMemoryMb: number;
  cpuCount: number;
  os: string;
  dataDir: string;
  dotMinecraftExists: boolean;
  dotMinecraftPath: string;
}

export interface JavaRuntime {
  path: string;
  version: string;
  majorVersion: number;
  vendor: string;
  arch: string;
  isManaged: boolean;
}

export interface MinecraftVersionSummary {
  id: string;
  versionType: string;
  releaseTime: string;
  url: string;
}

export interface LoaderVersionOption {
  version: string;
  stable: boolean;
}

export interface InstalledMod {
  fileName: string;
  name: string;
  version: string;
  author: string | null;
  iconUrl: string | null;
  source: ModSource;
  projectId: string | null;
  enabled: boolean;
  sizeBytes: number;
  contentKind: ContentKind;
}

export interface ModSearchItem {
  id: string;
  slug: string;
  title: string;
  description: string;
  author: string;
  iconUrl: string | null;
  downloads: number;
  updatedAt: string;
  categories: string[];
  source: ModSource;
  contentKind: ContentKind;
  websiteUrl: string;
  gallery: string[];
}

export interface ModSearchResponse {
  items: ModSearchItem[];
  totalHits: number;
  offset: number;
  limit: number;
}

export interface ModVersionFile {
  id: string;
  versionNumber: string;
  name: string;
  gameVersions: string[];
  loaders: string[];
  fileName: string;
  fileSize: number;
  downloadUrl: string | null;
  sha1: string | null;
  publishedAt: string;
  downloads: number;
  versionType: string;
  requiredDependencies: string[];
}

export interface DownloadProgressEvent {
  taskId: string;
  instanceId: string | null;
  stage: string;
  completedFiles: number;
  totalFiles: number;
  downloadedBytes: number;
  totalBytes: number;
  speedBytesPerSec: number;
  activeThreads: number;
  message: string;
  done: boolean;
}

export interface GameLogEvent {
  instanceId: string;
  timestamp: string;
  level: string;
  line: string;
}

export interface GameStatusEvent {
  instanceId: string;
  status: "preparing" | "running" | "stopped" | "crashed";
  pid: number | null;
  exitCode: number | null;
  message: string | null;
}

export interface LanPortEvent {
  instanceId: string;
  port: number;
}

export interface ModInstallResult {
  installedFiles: string[];
  dependenciesInstalled: number;
}

export interface ImportedEntry {
  fileName: string;
  detectedKind: string;
  targetInstanceId: string | null;
  message: string;
}

export interface ImportResult {
  imported: ImportedEntry[];
  createdInstance: Instance | null;
}

export interface InspectedFile {
  path: string;
  fileName: string;
  sizeBytes: number;
  detectedKind: string;
  isModpack: boolean;
  suggestedName: string;
  suggestedMcVersion: string | null;
  suggestedLoader: ModLoader | null;
  suggestedLoaderVersion: string | null;
  modCount: number;
  configCount: number;
  resourcepackCount: number;
  shaderCount: number;
  hasOptions: boolean;
  totalEntries: number;
  sampleEntries: string[];
}

export interface UrlReleaseAsset {
  name: string;
  downloadUrl: string;
  size: number;
  recommended: boolean;
  detectedKind: string;
}

export interface UrlInspectResult {
  provider: string;
  title: string;
  subtitle: string;
  version: string | null;
  projectId: string | null;
  contentKind: string;
  isModpack: boolean;
  suggestedMcVersion: string | null;
  suggestedLoader: ModLoader | null;
  assets: UrlReleaseAsset[];
}

export interface UpdateInfo {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseName: string;
  releaseNotes: string;
  releaseUrl: string;
  publishedAt: string;
  downloadUrl: string | null;
  assetName: string | null;
  assetSize: number;
}

export interface CoopStatus {
  offer?: import("./packTransfer").PackOffer | null;
  roomKey?: string | null;
  selfId?: number | null;
  deletedRoom?: string | null;
  disconnectedRoom?: string | null;
  mode: "idle" | "host" | "guest" | string;
  roomName: string;
  inviteCode: string | null;
  localPort: number | null;
  targetPort: number | null;
  connectedPeers: number;
  activeStreams: number;
  bytesSent: number;
  bytesReceived: number;
  relayUrl: string | null;
  lanBroadcasting: boolean;
  players?: CoopPlayer[];
  maxPlayers?: number;
  uploadSpeed?: number;
  downloadSpeed?: number;
  pack?: string | null;
  notice?: string | null;
}

export interface CoopPlayer {
  id: number;
  name: string;
  host: boolean;
  pending: boolean;
  joinedAt: number;
  ping: number | null;
  direct: boolean | null;
  skin?: string | null;
}
