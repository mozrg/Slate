use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ModLoader {
    Vanilla,
    Fabric,
    Quilt,
    Forge,
    NeoForge,
}

impl ModLoader {
    pub fn as_str(&self) -> &'static str {
        match self {
            ModLoader::Vanilla => "vanilla",
            ModLoader::Fabric => "fabric",
            ModLoader::Quilt => "quilt",
            ModLoader::Forge => "forge",
            ModLoader::NeoForge => "neoforge",
        }
    }

    pub fn curseforge_loader_id(&self) -> Option<u32> {
        match self {
            ModLoader::Forge => Some(1),
            ModLoader::Fabric => Some(4),
            ModLoader::Quilt => Some(5),
            ModLoader::NeoForge => Some(6),
            ModLoader::Vanilla => None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum AccountKind {
    Offline,
    Microsoft,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub id: String,
    pub username: String,
    pub uuid: String,
    pub kind: AccountKind,
    #[serde(default)]
    pub auth_flow: Option<String>,
    #[serde(default)]
    pub access_token: Option<String>,
    #[serde(default)]
    pub refresh_token: Option<String>,
    #[serde(default)]
    pub expires_at: Option<i64>,
    #[serde(default)]
    pub skin_url: Option<String>,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PublicAccount {
    pub id: String,
    pub username: String,
    pub uuid: String,
    pub kind: AccountKind,
    pub skin_url: Option<String>,
    pub created_at: i64,
}

impl From<&Account> for PublicAccount {
    fn from(acc: &Account) -> Self {
        Self {
            id: acc.id.clone(),
            username: acc.username.clone(),
            uuid: acc.uuid.clone(),
            kind: acc.kind.clone(),
            skin_url: acc.skin_url.clone(),
            created_at: acc.created_at,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Instance {
    pub id: String,
    pub name: String,
    pub mc_version: String,
    pub loader: ModLoader,
    pub loader_version: Option<String>,
    pub memory_mb: u32,
    pub java_path: Option<String>,
    pub jvm_args: String,
    pub window_width: u32,
    pub window_height: u32,
    pub created_at: i64,
    pub last_played: Option<i64>,
    pub play_time_secs: u64,
    #[serde(default)]
    pub mod_count: usize,
    #[serde(default)]
    pub is_running: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppConfig {
    pub language: String,
    pub default_memory_mb: u32,
    pub max_concurrent_downloads: usize,
    pub close_on_launch: bool,
    pub default_jvm_args: String,
    pub default_java_path: Option<String>,
    pub curseforge_api_key: String,
    pub microsoft_client_id: String,
    pub active_account_id: Option<String>,
    pub active_instance_id: Option<String>,
    pub data_dir: String,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            language: "ru".to_string(),
            default_memory_mb: 4096,
            max_concurrent_downloads: 24,
            close_on_launch: false,
            default_jvm_args: "-XX:+UseG1GC -XX:+UnlockExperimentalVMOptions -XX:G1NewSizePercent=20 -XX:G1ReservePercent=20 -XX:MaxGCPauseMillis=50 -XX:G1HeapRegionSize=32M".to_string(),
            default_java_path: None,
            curseforge_api_key: String::new(),
            // Empty by default: Slate uses official Microsoft Live WebView sign-in directly (no third-party launcher ID)
            microsoft_client_id: String::new(),
            active_account_id: None,
            active_instance_id: None,
            data_dir: String::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemInfo {
    pub total_memory_mb: u64,
    pub available_memory_mb: u64,
    pub cpu_count: usize,
    pub os: String,
    pub data_dir: String,
    pub dot_minecraft_exists: bool,
    pub dot_minecraft_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JavaRuntime {
    pub path: String,
    pub version: String,
    pub major_version: u32,
    pub vendor: String,
    pub arch: String,
    pub is_managed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MinecraftVersionSummary {
    pub id: String,
    pub version_type: String,
    pub release_time: String,
    pub url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoaderVersionOption {
    pub version: String,
    pub stable: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ModSource {
    Modrinth,
    CurseForge,
    Local,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ContentKind {
    Mod,
    Resourcepack,
    Shader,
    Modpack,
}

impl ContentKind {
    pub fn folder_name(&self) -> &'static str {
        match self {
            ContentKind::Mod => "mods",
            ContentKind::Resourcepack => "resourcepacks",
            ContentKind::Shader => "shaderpacks",
            ContentKind::Modpack => "mods",
        }
    }

    pub fn modrinth_project_type(&self) -> &'static str {
        match self {
            ContentKind::Mod => "mod",
            ContentKind::Resourcepack => "resourcepack",
            ContentKind::Shader => "shader",
            ContentKind::Modpack => "modpack",
        }
    }

    pub fn curseforge_class_id(&self) -> u32 {
        match self {
            ContentKind::Mod => 6,
            ContentKind::Resourcepack => 12,
            ContentKind::Shader => 6552,
            ContentKind::Modpack => 4471,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledModMeta {
    pub file_name: String,
    pub project_id: Option<String>,
    pub version_id: Option<String>,
    pub name: String,
    pub version: String,
    pub author: Option<String>,
    pub icon_url: Option<String>,
    pub source: ModSource,
    pub content_kind: ContentKind,
    pub installed_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledMod {
    pub file_name: String,
    pub name: String,
    pub version: String,
    pub author: Option<String>,
    pub icon_url: Option<String>,
    pub source: ModSource,
    pub project_id: Option<String>,
    pub enabled: bool,
    pub size_bytes: u64,
    pub content_kind: ContentKind,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModSearchItem {
    pub id: String,
    pub slug: String,
    pub title: String,
    pub description: String,
    pub author: String,
    pub icon_url: Option<String>,
    pub downloads: u64,
    pub updated_at: String,
    pub categories: Vec<String>,
    pub source: ModSource,
    pub content_kind: ContentKind,
    pub website_url: String,
    pub gallery: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModSearchResponse {
    pub items: Vec<ModSearchItem>,
    pub total_hits: u64,
    pub offset: u32,
    pub limit: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModVersionFile {
    pub id: String,
    pub version_number: String,
    pub name: String,
    pub game_versions: Vec<String>,
    pub loaders: Vec<String>,
    pub file_name: String,
    pub file_size: u64,
    pub download_url: Option<String>,
    pub sha1: Option<String>,
    pub published_at: String,
    pub downloads: u64,
    pub version_type: String,
    pub required_dependencies: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadProgressEvent {
    pub task_id: String,
    pub instance_id: Option<String>,
    pub stage: String,
    pub completed_files: usize,
    pub total_files: usize,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub speed_bytes_per_sec: u64,
    pub active_threads: usize,
    pub message: String,
    pub done: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GameLogEvent {
    pub instance_id: String,
    pub timestamp: String,
    pub level: String,
    pub line: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GameStatusEvent {
    pub instance_id: String,
    pub status: String,
    pub pid: Option<u32>,
    pub exit_code: Option<i32>,
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceCodePrompt {
    pub device_code: String,
    pub user_code: String,
    pub verification_uri: String,
    pub expires_in: u64,
    pub interval: u64,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateInstanceRequest {
    pub name: String,
    pub mc_version: String,
    pub loader: ModLoader,
    pub loader_version: Option<String>,
    pub memory_mb: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInstanceRequest {
    pub id: String,
    pub name: String,
    pub memory_mb: u32,
    pub java_path: Option<String>,
    pub jvm_args: String,
    pub window_width: u32,
    pub window_height: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModInstallResult {
    pub installed_files: Vec<String>,
    pub dependencies_installed: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct ModsMetadataStore {
    pub items: HashMap<String, InstalledModMeta>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportedEntry {
    pub file_name: String,
    pub detected_kind: String,
    pub target_instance_id: Option<String>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportResult {
    pub imported: Vec<ImportedEntry>,
    pub created_instance: Option<Instance>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UrlReleaseAsset {
    pub name: String,
    pub download_url: String,
    pub size: u64,
    pub recommended: bool,
    pub detected_kind: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UrlInspectResult {
    pub provider: String,
    pub title: String,
    pub subtitle: String,
    pub version: Option<String>,
    pub project_id: Option<String>,
    pub content_kind: String,
    pub assets: Vec<UrlReleaseAsset>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub current_version: String,
    pub latest_version: String,
    pub has_update: bool,
    pub release_name: String,
    pub release_notes: String,
    pub release_url: String,
    pub published_at: String,
    pub download_url: Option<String>,
    pub asset_name: Option<String>,
    pub asset_size: u64,
}
