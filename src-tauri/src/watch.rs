use crate::{commands::AppState, models::ContentKind, mods};
use std::sync::atomic::{AtomicU64, Ordering};
use tauri::{AppHandle, Emitter};

static GENERATION: AtomicU64 = AtomicU64::new(0);

#[tauri::command]
pub fn observe_mods(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    instance_id: Option<String>,
) -> Result<(), String> {
    let generation = GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
    let Some(id) = instance_id else { return Ok(()) };
    if !crate::workshop::valid(&id) {
        return Err("Некорректная сборка".into());
    }
    let storage = state.storage.clone();
    #[cfg(windows)]
    {
        let dir = storage.instance_dir(&id).join("mods");
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        std::thread::spawn(move || {
            let result = observe(&dir, generation, |names| {
                let items =
                    mods::installed_files(&storage, &id, ContentKind::Mod, names.as_deref())?;
                app.emit(
                    "mod-delta",
                    serde_json::json!({"id":id,"names":names,"items":items}),
                )?;
                Ok(())
            });
            if let Err(e) = result {
                let _ = app.emit("mod-watch-error", e.to_string());
            }
        });
    }
    Ok(())
}

#[cfg(windows)]
fn observe(
    dir: &std::path::Path,
    generation: u64,
    mut emit: impl FnMut(Option<Vec<String>>) -> anyhow::Result<()>,
) -> anyhow::Result<()> {
    use std::{
        io,
        os::windows::{fs::OpenOptionsExt, io::AsRawHandle},
        ptr::null_mut,
    };
    use windows_sys::Win32::{
        Foundation::WAIT_TIMEOUT,
        Storage::FileSystem::*,
        System::{Threading::WaitForSingleObject, IO::*},
    };
    let file = std::fs::OpenOptions::new()
        .read(true)
        .access_mode(FILE_LIST_DIRECTORY)
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OVERLAPPED)
        .open(dir)?;
    let handle = file.as_raw_handle();
    let mut buffer = vec![0u32; 16384];
    while GENERATION.load(Ordering::SeqCst) == generation {
        let mut bytes = 0;
        // Only one outstanding read per handle. Always drain it before dropping
        // the buffer and OVERLAPPED, including on navigation or window close.
        unsafe {
            let mut op: OVERLAPPED = std::mem::zeroed();
            if ReadDirectoryChangesW(
                handle,
                buffer.as_mut_ptr().cast(),
                65536,
                0,
                FILE_NOTIFY_CHANGE_FILE_NAME
                    | FILE_NOTIFY_CHANGE_SIZE
                    | FILE_NOTIFY_CHANGE_LAST_WRITE,
                null_mut(),
                &mut op,
                None,
            ) == 0
            {
                return Err(io::Error::last_os_error().into());
            }
            while WaitForSingleObject(handle, 400) == WAIT_TIMEOUT {
                if GENERATION.load(Ordering::SeqCst) != generation {
                    CancelIoEx(handle, &op);
                    GetOverlappedResult(handle, &op, &mut bytes, 1);
                    return Ok(());
                }
            }
            if GetOverlappedResult(handle, &op, &mut bytes, 1) == 0 {
                return Err(io::Error::last_os_error().into());
            }
        }
        if bytes == 0 {
            emit(None)?;
            continue;
        }
        let mut names = Vec::new();
        let mut at = 0;
        while at + 3 <= bytes as usize / 4 {
            let next = buffer[at] as usize;
            let len = buffer[at + 2] as usize;
            let raw: Vec<u8> = buffer[at + 3..]
                .iter()
                .flat_map(|x| x.to_le_bytes())
                .take(len)
                .collect();
            let name = String::from_utf16_lossy(
                &raw.chunks_exact(2)
                    .map(|p| u16::from_le_bytes([p[0], p[1]]))
                    .collect::<Vec<_>>(),
            );
            if name
                .trim_end_matches(".disabled")
                .to_lowercase()
                .ends_with(".jar")
            {
                names.push(name)
            }
            if next < 12 {
                break;
            }
            at += next / 4;
        }
        if !names.is_empty() {
            std::thread::sleep(std::time::Duration::from_millis(120));
            names.sort();
            names.dedup();
            if GENERATION.load(Ordering::SeqCst) == generation {
                emit(Some(names))?
            }
        }
    }
    Ok(())
}

#[test]
#[cfg(windows)]
fn windows_reports_changed_jar_and_stops() {
    use std::{sync::mpsc, time::Duration};
    let temp = tempfile::tempdir().unwrap();
    let dir = temp.path().to_owned();
    let generation = GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
    let (sender, receiver) = mpsc::channel();
    let worker = std::thread::spawn(move || {
        observe(&dir, generation, |names| {
            sender.send(names)?;
            Ok(())
        })
    });
    let mut found = false;
    for _ in 0..15 {
        std::fs::write(temp.path().join("test.jar"), b"jar").unwrap();
        if let Ok(Some(names)) = receiver.recv_timeout(Duration::from_millis(220)) {
            found = names.contains(&"test.jar".to_owned());
            break;
        }
    }
    GENERATION.fetch_add(1, Ordering::SeqCst);
    worker.join().unwrap().unwrap();
    assert!(found);
}
