use super::*;
use crate::multiplayer::StatusSink;

#[test]
fn rejects_private_and_unsafe_paths() {
    for name in [
        "saves/world.dat",
        "options.txt",
        "logs/latest.log",
        "config/accounts.json",
        "config/../a.json",
        "mods/C:mod.jar",
        "mods/CON.jar",
        "config/x\\other.toml",
        "resourcepacks/a.exe",
        "scripts/a.bat",
        "mods/a/b.jar",
    ] {
        assert!(!allowed(name, true), "{name}");
    }
    assert!(allowed("shaderpacks/My Shader.zip", false));
    assert!(!allowed("config/mod.json", false));
    assert!(allowed("kubejs/server_scripts/test.js", true));
}
#[tokio::test]
async fn direct_transfer_resumes_and_reuses_files() -> Result<()> {
    let sink = || StatusSink(Arc::new(|_| {}));
    let tmp = tempfile::tempdir()?;
    let src = Storage {
        base_dir: tmp.path().join("source"),
    };
    let dst = Storage {
        base_dir: tmp.path().join("target"),
    };
    src.ensure_dirs()?;
    dst.ensure_dirs()?;
    let i: Instance = serde_json::from_value(serde_json::json!({
        "id":"p2p-test","name":"Private","mcVersion":"1.21","loader":"fabric","memoryMb":4096,
        "jvmArgs":"-Dcustom=true","windowWidth":900,"windowHeight":600,"createdAt":0,"playTimeSecs":9
    }))?;
    src.save_instance(&i)?;
    let base = src.instance_dir(&i.id);
    let data = vec![42u8; 2 * 1024 * 1024];
    fs::write(base.join("mods/custom.jar"), &data)?;
    fs::write(base.join("config/example.toml"), b"example")?;
    fs::write(base.join("config/tokens.json"), b"private")?;
    fs::write(base.join("options.txt"), b"personal")?;
    fs::write(base.join("resourcepacks/empty.zip"), b"")?;
    let host = CoopManager::new();
    let guest = CoopManager::new();
    let st = host
        .start_host(sink(), 0, "test".into(), "H".into(), 4, true, None, None)
        .await?;
    let key = st.room_key.unwrap();
    let room = host.host_room(&key).await?;
    let snap = Arc::new(snapshot(&src, &i.id, true, 0)?);
    let offer = snap.offer.clone();
    assert_eq!(offer.files, 3);
    room.lock().unwrap().share = Some(snap.clone());
    let joined = guest
        .join_room(sink(), st.invite_code.unwrap(), "G".into())
        .await?;
    let id = joined.self_id.unwrap();
    assert!(joined.offer.is_none());
    assert!(permitted(&room, id).is_err());
    host.player(&key, id, true).await?;
    timeout(Duration::from_secs(8), async {
        while crate::multiplayer::only(&guest).await.offer.is_none() {
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    })
    .await?;
    let (conn, off) = guest.download_source(&key, &offer.revision).await?;
    let partial = cache_dir(&dst, &key)?;
    fs::create_dir_all(&partial)?;
    let entry = snap
        .entries
        .iter()
        .find(|f| f.path.ends_with(".jar"))
        .unwrap();
    // A corrupted partial download must not produce an installed instance.
    fs::write(part(&partial, entry), b"corrupt")?;
    let error = receive(&conn, &dst, &key, &off, |_| {}).await.unwrap_err();
    assert!(error.to_string().contains("SHA-256"), "{error:#}");
    assert!(dst.load_instances().is_empty());
    assert!(!part(&partial, entry).exists());
    fs::write(part(&partial, entry), &data[..12345])?;
    fs::write(base.join("mods/custom.jar"), b"changed after sharing")?;
    let result = receive(&conn, &dst, &key, &off, |_| {}).await?;
    let installed = dst.instance_dir(&result.id);
    assert_eq!(fs::read(installed.join("mods/custom.jar"))?, data);
    assert_eq!(fs::read(installed.join("config/example.toml"))?, b"example");
    assert!(!installed.join("config/tokens.json").exists());
    assert_ne!(result.jvm_args, i.jvm_args);
    // Previous files are verified locally. Removing the host copy proves no second fetch.
    fs::remove_file(snap.dir.path().join("0"))?;
    let next = receive(&conn, &dst, &key, &off, |_| {}).await?;
    assert_eq!(
        fs::read(dst.instance_dir(&next.id).join("mods/custom.jar"))?,
        data
    );
    room.lock().unwrap().share = None;
    assert!(permitted(&room, id).is_err());
    host.stop(&sink()).await;
    Ok(())
}
