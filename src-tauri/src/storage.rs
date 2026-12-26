use crate::models::{file_to_png_data_url, Account, AppConfig, Instance, ModsMetadataStore};
use anyhow::{Context, Result};
use std::fs;
use std::path::{Path, PathBuf};

pub struct Storage {
    pub base_dir: PathBuf,
}

impl Storage {
    pub fn new() -> Result<Self> {
        let base_dir = dirs::data_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("SlateLauncher");
        let storage = Self { base_dir };
        storage.ensure_dirs()?;
        Ok(storage)
    }

    pub fn ensure_dirs(&self) -> Result<()> {
        for sub in [
            "",
            "instances",
            "assets",
            "assets/indexes",
            "assets/objects",
            "libraries",
            "versions",
            "runtimes",
            "cache",
        ] {
            let p = if sub.is_empty() {
                self.base_dir.clone()
            } else {
                self.base_dir.join(sub)
            };
            fs::create_dir_all(&p)
                .with_context(|| format!("Failed to create directory {}", p.display()))?;
        }
        Ok(())
    }

    pub fn config_path(&self) -> PathBuf {
        self.base_dir.join("config.json")
    }

    pub fn accounts_path(&self) -> PathBuf {
        self.base_dir.join("accounts.json")
    }

    pub fn instances_dir(&self) -> PathBuf {
        self.base_dir.join("instances")
    }

    pub fn instance_dir(&self, id: &str) -> PathBuf {
        self.instances_dir().join(id)
    }

    pub fn instance_json_path(&self, id: &str) -> PathBuf {
        self.instance_dir(id).join("instance.json")
    }

    pub fn instance_mods_meta_path(&self, id: &str) -> PathBuf {
        self.instance_dir(id).join("mods_meta.json")
    }

    pub fn assets_dir(&self) -> PathBuf {
        self.base_dir.join("assets")
    }

    pub fn libraries_dir(&self) -> PathBuf {
        self.base_dir.join("libraries")
    }

    pub fn versions_dir(&self) -> PathBuf {
        self.base_dir.join("versions")
    }

    pub fn runtimes_dir(&self) -> PathBuf {
        self.base_dir.join("runtimes")
    }

    pub fn cache_dir(&self) -> PathBuf {
        self.base_dir.join("cache")
    }

    pub fn load_config(&self) -> AppConfig {
        let path = self.config_path();
        let mut cfg = fs::read_to_string(&path)
            .ok()
            .and_then(|s| serde_json::from_str::<AppConfig>(&s).ok())
            .unwrap_or_default();
        cfg.data_dir = self.base_dir.to_string_lossy().to_string();
        if cfg.max_concurrent_downloads == 0 {
            cfg.max_concurrent_downloads = 24;
        }
        if cfg.default_memory_mb < 512 {
            cfg.default_memory_mb = 4096;
        }
        // Never keep legacy third-party launcher client IDs
        if cfg.microsoft_client_id == "c36a9fb6-4f2a-41ff-90bd-ae7cc92031eb" {
            cfg.microsoft_client_id.clear();
        }
        cfg
    }

    pub fn save_config(&self, config: &AppConfig) -> Result<()> {
        let mut cfg = config.clone();
        cfg.data_dir = self.base_dir.to_string_lossy().to_string();
        let data = serde_json::to_string_pretty(&cfg)?;
        atomic_write(&self.config_path(), data.as_bytes())
    }

    pub fn load_accounts(&self) -> Vec<Account> {
        fs::read_to_string(self.accounts_path())
            .ok()
            .and_then(|s| serde_json::from_str::<Vec<Account>>(&s).ok())
            .unwrap_or_default()
    }

    pub fn save_accounts(&self, accounts: &[Account]) -> Result<()> {
        let data = serde_json::to_string_pretty(accounts)?;
        atomic_write(&self.accounts_path(), data.as_bytes())
    }

    pub fn load_instances(&self) -> Vec<Instance> {
        let dir = self.instances_dir();
        let mut list = Vec::new();
        if let Ok(entries) = fs::read_dir(&dir) {
            for entry in entries.flatten() {
                if entry.path().is_dir() {
                    let meta = entry.path().join("instance.json");
                    if let Ok(raw) = fs::read_to_string(&meta) {
                        if let Ok(mut inst) = serde_json::from_str::<Instance>(&raw) {
                            inst.mod_count = count_mods_in_dir(&entry.path().join("mods"));
                            inst.icon_data_url = inst.icon_path.as_deref().and_then(file_to_png_data_url);
                            list.push(inst);
                        }
                    }
                }
            }
        }
        list.sort_by(|a, b| {
            b.last_played
                .unwrap_or(0)
                .cmp(&a.last_played.unwrap_or(0))
                .then_with(|| b.created_at.cmp(&a.created_at))
        });
        list
    }

    pub fn load_instance(&self, id: &str) -> Result<Instance> {
        let path = self.instance_json_path(id);
        let raw = fs::read_to_string(&path)
            .with_context(|| format!("Instance {} not found", id))?;
        let mut inst: Instance = serde_json::from_str(&raw)?;
        inst.mod_count = count_mods_in_dir(&self.instance_dir(id).join("mods"));
        inst.icon_data_url = inst.icon_path.as_deref().and_then(file_to_png_data_url);
        Ok(inst)
    }

    pub fn save_instance(&self, instance: &Instance) -> Result<()> {
        let inst_dir = self.instance_dir(&instance.id);
        for sub in ["", "mods", "resourcepacks", "shaderpacks", "config", "saves", "logs"] {
            let p = if sub.is_empty() {
                inst_dir.clone()
            } else {
                inst_dir.join(sub)
            };
            fs::create_dir_all(p)?;
        }
        let data = serde_json::to_string_pretty(instance)?;
        atomic_write(&self.instance_json_path(&instance.id), data.as_bytes())
    }

    pub fn delete_instance(&self, id: &str) -> Result<()> {
        let dir = self.instance_dir(id);
        if dir.exists() {
            fs::remove_dir_all(&dir)?;
        }
        Ok(())
    }

    pub fn load_mods_meta(&self, instance_id: &str) -> ModsMetadataStore {
        let path = self.instance_mods_meta_path(instance_id);
        fs::read_to_string(path)
            .ok()
            .and_then(|s| serde_json::from_str::<ModsMetadataStore>(&s).ok())
            .unwrap_or_default()
    }

    pub fn save_mods_meta(&self, instance_id: &str, store: &ModsMetadataStore) -> Result<()> {
        let path = self.instance_mods_meta_path(instance_id);
        let data = serde_json::to_string_pretty(store)?;
        atomic_write(&path, data.as_bytes())
    }
}

pub fn count_mods_in_dir(mods_dir: &Path) -> usize {
    fs::read_dir(mods_dir)
        .map(|entries| {
            entries
                .flatten()
                .filter(|e| {
                    let name = e.file_name().to_string_lossy().to_lowercase();
                    name.ends_with(".jar") || name.ends_with(".jar.disabled")
                })
                .count()
        })
        .unwrap_or(0)
}

pub fn atomic_write(path: &Path, bytes: &[u8]) -> Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, bytes)?;
    if path.exists() {
        let _ = fs::remove_file(path);
    }
    fs::rename(&tmp, path)?;
    Ok(())
}
