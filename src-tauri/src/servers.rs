use anyhow::{ensure, Result};
use serde_json::{json, Value};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpStream,
    time::{timeout, Duration, Instant},
};
pub fn address(input: &str) -> Result<(&str, u16)> {
    let (host, port) = input.split_once(':').unwrap_or((input, "25565"));
    let port = port.parse::<u16>()?;
    ensure!(
        port > 0
            && !host.is_empty()
            && host.len() <= 253
            && !host.starts_with('-')
            && host
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'-' | b'_')),
        "Укажите домен или IPv4 и порт"
    );
    Ok((host, port))
}
fn var(mut n: usize, out: &mut Vec<u8>) {
    while n >= 128 {
        out.push(n as u8 | 128);
        n >>= 7;
    }
    out.push(n as u8);
}
async fn length(stream: &mut TcpStream) -> Result<usize> {
    let mut n = 0;
    for i in 0..3 {
        let byte = stream.read_u8().await?;
        n |= ((byte & 127) as usize) << (7 * i);
        if byte < 128 {
            return Ok(n);
        }
    }
    anyhow::bail!("Недопустимый размер ответа")
}
async fn query(input: &str) -> Result<Value> {
    let (host, port) = address(input)?;
    let mut s = TcpStream::connect((host, port)).await?;
    let mut body = vec![0, 47];
    var(host.len(), &mut body);
    body.extend(host.as_bytes());
    body.extend(port.to_be_bytes());
    body.push(1);
    let mut packet = Vec::new();
    var(body.len(), &mut packet);
    packet.extend(body);
    packet.extend([1, 0]);
    s.write_all(&packet).await?;
    let size = length(&mut s).await?;
    ensure!(size <= 1048580 && s.read_u8().await? == 0);
    let len = length(&mut s).await?;
    ensure!(len < size);
    let mut data = vec![0; len];
    s.read_exact(&mut data).await?;
    let v: Value = serde_json::from_slice(&data)?;
    let start = Instant::now();
    let ping = [9, 1, 0, 0, 0, 0, 0, 0, 0, 1];
    s.write_all(&ping).await?;
    let mut pong = [0; 10];
    s.read_exact(&mut pong).await?;
    ensure!(ping == pong);
    Ok(
        json!({"ms":start.elapsed().as_millis(),"online":v["players"]["online"].as_u64(),"max":v["players"]["max"].as_u64()}),
    )
}
#[tauri::command]
pub async fn server_status(server: String) -> Result<Value, String> {
    timeout(Duration::from_secs(5), query(&server))
        .await
        .map_err(|_| "Тайм-аут".to_owned())?
        .map_err(|e| e.to_string())
}
#[test]
fn parses_address() {
    assert_eq!(
        address("mc.example.org").unwrap(),
        ("mc.example.org", 25565)
    );
    assert!(address("--bad:0").is_err());
    assert!(address("host:65536").is_err());
}

#[tokio::test]
async fn status_and_ping_round_trip() -> Result<()> {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await?;
    let addr = listener.local_addr()?.to_string();
    let task = tokio::spawn(async move {
        let (mut stream, _) = listener.accept().await.unwrap();
        let size = length(&mut stream).await.unwrap();
        let mut handshake = vec![0; size + 2];
        stream.read_exact(&mut handshake).await.unwrap();
        assert_eq!(&handshake[size - 1..], &[1, 1, 0]);
        let body =
            json!({"players":{"online":7,"max":42},"description":"x".repeat(150)}).to_string();
        let mut status = vec![0];
        var(body.len(), &mut status);
        status.extend(body.as_bytes());
        let mut response = vec![];
        var(status.len(), &mut response);
        response.extend(status);
        stream.write_all(&response).await.unwrap();
        let mut ping = [0u8; 10];
        stream.read_exact(&mut ping).await.unwrap();
        stream.write_all(&ping).await.unwrap();
    });
    let result = server_status(addr).await.unwrap();
    task.await?;
    assert_eq!(result["online"], 7);
    assert_eq!(result["max"], 42);
    assert!(result["ms"].is_number());
    Ok(())
}
