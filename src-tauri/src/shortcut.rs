//! Desktop shortcuts that start one instance.
use crate::commands::AppState;
use std::sync::Mutex;
use tauri::State;

// Retain the latest shortcut until the webview is listening, including during startup.
pub struct LaunchRequest(Mutex<Option<String>>);

impl LaunchRequest {
    pub fn new(args: impl Iterator<Item = String>) -> Self {
        let request = Self(Mutex::new(None));
        request.receive(args);
        request
    }

    pub fn receive(&self, args: impl Iterator<Item = String>) -> bool {
        let Some(id) = args.skip_while(|a| a != "--launch").nth(1) else {
            return false;
        };
        if !crate::workshop::valid(&id) || id.starts_with("--") {
            return false;
        }
        *self.0.lock().unwrap() = Some(id);
        true
    }

    fn take(&self) -> Option<String> {
        self.0.lock().unwrap().take()
    }
}

#[tauri::command]
pub fn take_launch_request(request: State<'_, LaunchRequest>) -> Option<String> {
    request.take()
}

#[test]
fn shortcut_is_consumed_once_and_plain_reopen_preserves_it() {
    let args = |s: &'static str| s.split_whitespace().map(str::to_owned);
    let request = LaunchRequest::new(args("Slate --launch first"));
    assert_eq!(request.take().as_deref(), Some("first"));
    assert!(request.take().is_none());
    assert!(request.receive(args("Slate --launch second")));
    assert!(!request.receive(args("Slate")));
    assert!(!request.receive(args("Slate --launch ../bad")));
    assert_eq!(request.take().as_deref(), Some("second"));
    assert!(request.take().is_none());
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
