//! Standalone Windows update helper, embedded in both installed and portable Slate.
#![windows_subsystem = "windows"]
use std::{env, fs, io, path::Path, process::Command, thread, time::Duration};

fn replace(target: &Path, staged: &Path, backup: &Path) -> io::Result<()> {
    // Windows keeps the executable locked until the launcher exits.
    for attempt in 0..100 {
        match fs::rename(target, backup) {
            Ok(()) => break,
            Err(e) if attempt == 99 => return Err(e),
            Err(_) => thread::sleep(Duration::from_millis(100)),
        }
    }
    let launch = || {
        Command::new(target)
            .env("SLATE_UPDATE_DIR", staged.parent().unwrap())
            .spawn()
            .map(|_| ())
    };
    if let Err(err) = fs::rename(staged, target).and_then(|_| launch()) {
        fs::rename(backup, target)?;
        launch()?;
        return Err(err);
    }
    let _ = fs::remove_file(backup);
    Ok(())
}

fn main() {
    let Some(target) = env::args_os().nth(1) else {
        return;
    };
    let dir = env::current_exe().unwrap().parent().unwrap().to_owned();
    thread::sleep(Duration::from_millis(800));
    if let Err(err) = replace(
        Path::new(&target),
        &dir.join("new.exe"),
        &dir.join("previous.exe"),
    ) {
        #[link(name = "user32")]
        extern "system" {
            fn MessageBoxW(hwnd: usize, text: *const u16, title: *const u16, flags: u32) -> i32;
        }
        let message: Vec<_> = format!("Slate update failed: {err}\n{}\0", dir.display())
            .encode_utf16()
            .collect();
        let title: Vec<_> = "Slate Updater\0".encode_utf16().collect();
        unsafe {
            MessageBoxW(0, message.as_ptr(), title.as_ptr(), 16);
        }
    }
}
