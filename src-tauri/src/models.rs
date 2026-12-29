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
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum AccountKind {
    Offline,
    Microsoft,
}

fn default_skin_model() -> String {
    "classic".to_string()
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
    #[serde(default)]
    pub skin_path: Option<String>,
    #[serde(default = "default_skin_model")]
    pub skin_model: String,
    #[serde(default)]
    pub cape_path: Option<String>,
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
    pub skin_model: String,
    pub skin_data_url: Option<String>,
    pub cape_data_url: Option<String>,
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
            skin_model: if acc.skin_model.is_empty() {
                "classic".to_string()
            } else {
                acc.skin_model.clone()
            },
            skin_data_url: acc.skin_path.as_deref().and_then(file_to_png_data_url),
            cape_data_url: acc.cape_path.as_deref().and_then(file_to_png_data_url),
            created_at: acc.created_at,
        }
    }
}

pub fn file_to_png_data_url(path: &str) -> Option<String> {
    use base64::Engine;
    let bytes = std::fs::read(path).ok()?;
    let lower = path.to_lowercase();
    let mime = if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
        "image/jpeg"
    } else if lower.ends_with(".webp") {
        "image/webp"
    } else {
        "image/png"
    };
    let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
    Some(format!("data:{};base64,{}", mime, b64))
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
    pub accent_color: Option<String>,
    #[serde(default)]
    pub icon_path: Option<String>,
    #[serde(default)]
    pub icon_data_url: Option<String>,
    #[serde(default)]
    pub notes: String,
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
    #[serde(default)]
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
    Github,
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
pub struct LanPortEvent {
    pub instance_id: String,
    pub port: u16,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateInstanceRequest {
    pub name: String,
    pub mc_version: String,
    pub loader: ModLoader,
    pub loader_version: Option<String>,
    pub memory_mb: Option<u32>,
    pub accent_color: Option<String>,
    pub notes: Option<String>,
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
    pub accent_color: Option<String>,
    pub notes: String,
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
pub struct InspectedFile {
    pub path: String,
    pub file_name: String,
    pub size_bytes: u64,
    /// "modrinth_pack" | "curseforge_pack" | "folder_modpack" | "mod" | "shader" | "resourcepack" | "unknown"
    pub detected_kind: String,
    pub is_modpack: bool,
    pub suggested_name: String,
    pub suggested_mc_version: Option<String>,
    pub suggested_loader: Option<ModLoader>,
    pub suggested_loader_version: Option<String>,
    pub mod_count: usize,
    pub config_count: usize,
    pub resourcepack_count: usize,
    pub shader_count: usize,
    pub has_options: bool,
    pub total_entries: usize,
    pub sample_entries: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportExecuteRequest {
    pub paths: Vec<String>,
    /// "new_instance" | "into_instance"
    pub mode: String,
    pub target_instance_id: Option<String>,
    pub content_kind: Option<ContentKind>,
    pub new_instance_name: Option<String>,
    pub mc_version: Option<String>,
    pub loader: Option<ModLoader>,
    pub loader_version: Option<String>,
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
    pub is_modpack: bool,
    pub suggested_mc_version: Option<String>,
    pub suggested_loader: Option<ModLoader>,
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

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CoopStatus {
    #[serde(default)]
    pub offer: Option<crate::multiplayer::transfer::Offer>,
    pub room_key: Option<String>,
    pub self_id: Option<u64>,
    pub deleted_room: Option<String>,
    #[serde(default)]
    pub disconnected_room: Option<String>,
    /// "idle" | "host" | "guest"
    pub mode: String,
    pub room_name: String,
    pub invite_code: Option<String>,
    pub local_port: Option<u16>,
    pub target_port: Option<u16>,
    pub connected_peers: usize,
    pub active_streams: usize,
    pub bytes_sent: u64,
    pub bytes_received: u64,
    pub relay_url: Option<String>,
    pub lan_broadcasting: bool,
    pub players: Vec<PlayerInfo>,
    pub max_players: usize,
    pub upload_speed: u64,
    pub download_speed: u64,
    pub pack: Option<String>,
    pub notice: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayerInfo {
    pub id: u64,
    pub name: String,
    pub host: bool,
    pub pending: bool,
    pub joined_at: i64,
    pub ping: Option<u32>,
    pub direct: Option<bool>,
    /// Hash of the player's skin; the image itself is sent once.
    #[serde(default)]
    pub skin: Option<String>,
}

impl Default for CoopStatus {
    fn default() -> Self {
        Self {
            room_key: None,
            self_id: None,
            offer: None,
            deleted_room: None,
            disconnected_room: None,
            mode: "idle".to_string(),
            room_name: String::new(),
            invite_code: None,
            local_port: None,
            target_port: None,
            connected_peers: 0,
            active_streams: 0,
            bytes_sent: 0,
            bytes_received: 0,
            relay_url: None,
            lan_broadcasting: false,
            players: Vec::new(),
            max_players: 0,
            upload_speed: 0,
            download_speed: 0,
            pack: None,
            notice: None,
        }
    }
}
