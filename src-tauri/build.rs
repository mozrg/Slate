fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        println!("cargo:rerun-if-changed=update_helper.rs");
        let out = std::path::PathBuf::from(std::env::var_os("OUT_DIR").unwrap());
        let status = std::process::Command::new(std::env::var_os("RUSTC").unwrap())
            .args([
                "--edition=2021",
                "-Copt-level=s",
                "-Cpanic=abort",
                "--target",
            ])
            .arg(std::env::var_os("TARGET").unwrap())
            .args(["update_helper.rs", "-o"])
            .arg(out.join("Slate-Updater.exe"))
            .status()
            .expect("build Slate updater");
        assert!(status.success(), "failed to build Slate updater");
    }
    tauri_build::build()
}
