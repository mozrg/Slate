//! Desktop shortcuts that start one instance.
use crate::commands::AppState;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::State;

/// The instance named by `--launch <id>`, handed out once.
#[tauri::command]
pub fn take_launch_request() -> Option<String> {
    static TAKEN: AtomicBool = AtomicBool::new(false);
    if TAKEN.swap(true, Ordering::SeqCst) {
        return None;
    }
    std::env::args().skip_while(|a| a != "--launch").nth(1)
}

fn file_name(name: &str) -> String {
    let clean: String = name.chars().filter(|c| !c.is_control() && !"<>:\"/\\|?*".contains(*c)).take(60).collect();
    let clean = clean.trim().trim_end_matches('.').to_string();
    if clean.is_empty() { "Minecraft".into() } else { clean }
}

#[tauri::command]
pub fn create_shortcut(state: State<'_, AppState>, instance_id: String) -> Result<String, String> {
    let instance = state.storage.load_instance(&instance_id).map_err(|e| e.to_string())?;
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let desktop = dirs::desktop_dir().ok_or("Рабочий стол не найден")?;
        let path = desktop.join(format!("{} — Slate.lnk", file_name(&instance.name)));
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        // Values go through the environment, so names are never parsed as script.
        let script = "$s=(New-Object -ComObject WScript.Shell).CreateShortcut($env:SLATE_LNK);\
            $s.TargetPath=$env:SLATE_EXE;$s.Arguments='--launch '+$env:SLATE_ID;$s.IconLocation=$env:SLATE_EXE+',0';$s.Save()";
        let status = std::process::Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-Command", script])
            .env("SLATE_LNK", &path)
            .env("SLATE_EXE", &exe)
            .env("SLATE_ID", &instance.id)
            .creation_flags(0x0800_0000)
            .status()
            .map_err(|e| e.to_string())?;
        if !status.success() {
            return Err("Не удалось создать ярлык".into());
        }
        Ok(path.to_string_lossy().into_owned())
    }
    #[cfg(not(windows))]
    {
        let _ = file_name(&instance.name);
        Err("Ярлыки поддерживаются только в Windows".into())
    }
}
