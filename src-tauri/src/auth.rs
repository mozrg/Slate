use crate::models::{Account, AccountKind, DeviceCodePrompt};
use anyhow::{anyhow, Result};
use md5::{Digest, Md5};
use reqwest::Client;
use serde::Deserialize;
use serde_json::json;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tokio::sync::oneshot;

/// Official Microsoft/Minecraft desktop OAuth client ID (official Live SDK endpoint —
/// displays Microsoft / Xbox Live directly, never a third-party launcher).
const LIVE_CLIENT_ID: &str = "00000000402b5328";
const LIVE_REDIRECT_URI: &str = "https://login.live.com/oauth20_desktop.srf";
const LIVE_SCOPE: &str = "service::user.auth.xboxlive.com::MBI_SSL";

/// Generates Minecraft's exact offline player UUIDv3 (`OfflinePlayer:<username>`).
pub fn offline_uuid(username: &str) -> String {
    let mut hasher = Md5::new();
    hasher.update(format!("OfflinePlayer:{}", username).as_bytes());
    let mut bytes: [u8; 16] = hasher.finalize().into();
    bytes[6] = (bytes[6] & 0x0f) | 0x30; // version 3
    bytes[8] = (bytes[8] & 0x3f) | 0x80; // RFC 4122 variant
    format!(
        "{:02x}{:02x}{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}{:02x}{:02x}{:02x}{:02x}",
        bytes[0], bytes[1], bytes[2], bytes[3],
        bytes[4], bytes[5],
        bytes[6], bytes[7],
        bytes[8], bytes[9],
        bytes[10], bytes[11], bytes[12], bytes[13], bytes[14], bytes[15]
    )
}

pub fn create_offline_account(username: &str) -> Result<Account> {
    let clean = username.trim();
    if clean.len() < 2 || clean.len() > 24 {
        return Err(anyhow!("Username must be between 2 and 24 characters"));
    }
    if !clean
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return Err(anyhow!(
            "Username may only contain Latin letters, numbers, _ and -"
        ));
    }

    Ok(Account {
        id: uuid::Uuid::new_v4().to_string(),
        username: clean.to_string(),
        uuid: offline_uuid(clean),
        kind: AccountKind::Offline,
        auth_flow: Some("offline".to_string()),
        access_token: None,
        refresh_token: None,
        expires_at: None,
        skin_url: None,
        created_at: chrono::Utc::now().timestamp(),
    })
}

/// Native Slate Microsoft OAuth login inside a dedicated WebView2 popup window.
/// Uses Microsoft's official Live OAuth endpoint directly (no third-party launcher branding).
pub async fn login_microsoft_webview(app: &AppHandle, client: &Client) -> Result<Account> {
    // Close any leftover auth window
    if let Some(existing) = app.get_webview_window("slate-ms-auth") {
        let _ = existing.close();
    }

    let auth_url_str = format!(
        "https://login.live.com/oauth20_authorize.srf?client_id={}&response_type=code&scope={}&redirect_uri={}&prompt=select_account",
        LIVE_CLIENT_ID,
        urlencoding::encode(LIVE_SCOPE),
        urlencoding::encode(LIVE_REDIRECT_URI),
    );
    let parsed_url: tauri::Url = auth_url_str.parse()?;

    let (tx, rx) = oneshot::channel::<Result<String>>();
    let shared_tx = Arc::new(Mutex::new(Some(tx)));
    let nav_tx = shared_tx.clone();
    let close_tx = shared_tx.clone();
    let app_for_nav = app.clone();

    let win = WebviewWindowBuilder::new(app, "slate-ms-auth", WebviewUrl::External(parsed_url))
        .title("Slate · Microsoft")
        .inner_size(480.0, 660.0)
        .min_inner_size(420.0, 560.0)
        .center()
        .resizable(true)
        .on_navigation(move |url| {
            let s = url.as_str();
            if s.starts_with(LIVE_REDIRECT_URI) {
                let mut code: Option<String> = None;
                let mut err_desc: Option<String> = None;
                for (k, v) in url.query_pairs() {
                    if k == "code" {
                        code = Some(v.into_owned());
                    } else if k == "error_description" || k == "error" {
                        err_desc = Some(v.into_owned());
                    }
                }
                if let Ok(mut guard) = nav_tx.lock() {
                    if let Some(sender) = guard.take() {
                        if let Some(c) = code {
                            let _ = sender.send(Ok(c));
                        } else {
                            let _ = sender.send(Err(anyhow!(
                                "{}",
                                err_desc.unwrap_or_else(|| "Authorization cancelled".to_string())
                            )));
                        }
                    }
                }
                if let Some(w) = app_for_nav.get_webview_window("slate-ms-auth") {
                    let _ = w.close();
                }
                return false;
            }
            true
        })
        .build()?;

    win.on_window_event(move |event| {
        if let WindowEvent::Destroyed = event {
            if let Ok(mut guard) = close_tx.lock() {
                if let Some(sender) = guard.take() {
                    let _ = sender.send(Err(anyhow!("Sign-in window closed")));
                }
            }
        }
    });

    let auth_code = rx
        .await
        .map_err(|_| anyhow!("Microsoft sign-in interrupted"))??;

    // Exchange code for Live OAuth tokens
    let token_resp = client
        .post("https://login.live.com/oauth20_token.srf")
        .form(&[
            ("client_id", LIVE_CLIENT_ID),
            ("code", auth_code.as_str()),
            ("grant_type", "authorization_code"),
            ("redirect_uri", LIVE_REDIRECT_URI),
            ("scope", LIVE_SCOPE),
        ])
        .send()
        .await?;

    let token: MsaTokenResponse = token_resp.json().await?;
    if let Some(err) = token.error {
        return Err(anyhow!(
            "{}: {}",
            err,
            token.error_description.unwrap_or_default()
        ));
    }

    let msa_access = token
        .access_token
        .ok_or_else(|| anyhow!("Missing access token from Microsoft Live"))?;

    exchange_msa_to_minecraft(client, &msa_access, token.refresh_token, true).await
}

#[derive(Deserialize)]
struct DeviceCodeResponse {
    device_code: String,
    user_code: String,
    verification_uri: String,
    expires_in: u64,
    interval: Option<u64>,
    message: Option<String>,
}

/// Optional custom Azure App Registration Device Code flow (only used if user configured
/// their own Azure Client ID in Settings).
pub async fn start_microsoft_device_auth(
    client: &Client,
    client_id: &str,
) -> Result<DeviceCodePrompt> {
    let cid = client_id.trim();
    if cid.is_empty() {
        return Err(anyhow!(
            "Configure your own Microsoft Azure Client ID in Settings to use Device Code login"
        ));
    }

    let resp = client
        .post("https://login.microsoftonline.com/consumers/oauth2/v2.0/devicecode")
        .form(&[
            ("client_id", cid),
            ("scope", "XboxLive.signin offline_access"),
        ])
        .send()
        .await?;

    if !resp.status().is_success() {
        let body = resp.text().await.unwrap_or_default();
        return Err(anyhow!("Microsoft device auth failed: {}", body));
    }

    let parsed: DeviceCodeResponse = resp.json().await?;
    Ok(DeviceCodePrompt {
        device_code: parsed.device_code,
        user_code: parsed.user_code,
        verification_uri: parsed.verification_uri,
        expires_in: parsed.expires_in,
        interval: parsed.interval.unwrap_or(5),
        message: parsed.message.unwrap_or_default(),
    })
}

#[derive(Deserialize)]
struct MsaTokenResponse {
    access_token: Option<String>,
    refresh_token: Option<String>,
    error: Option<String>,
    error_description: Option<String>,
}

#[derive(Deserialize)]
struct XblResponse {
    #[serde(rename = "Token")]
    token: String,
    #[serde(rename = "DisplayClaims")]
    display_claims: XblDisplayClaims,
}

#[derive(Deserialize)]
struct XblDisplayClaims {
    xui: Vec<XblXui>,
}

#[derive(Deserialize)]
struct XblXui {
    uhs: String,
}

#[derive(Deserialize)]
struct McLoginResponse {
    access_token: String,
    expires_in: i64,
}

#[derive(Deserialize)]
struct McProfileResponse {
    id: String,
    name: String,
    #[serde(default)]
    skins: Vec<McSkin>,
}

#[derive(Deserialize)]
struct McSkin {
    url: String,
    state: Option<String>,
}

pub async fn poll_microsoft_device_auth(
    client: &Client,
    client_id: &str,
    device_code: &str,
) -> Result<Option<Account>> {
    let resp = client
        .post("https://login.microsoftonline.com/consumers/oauth2/v2.0/token")
        .form(&[
            ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
            ("client_id", client_id.trim()),
            ("device_code", device_code),
        ])
        .send()
        .await?;

    let token: MsaTokenResponse = resp.json().await?;
    if let Some(ref err) = token.error {
        if err == "authorization_pending" || err == "slow_down" {
            return Ok(None);
        }
        return Err(anyhow!(
            "{}: {}",
            err,
            token.error_description.unwrap_or_default()
        ));
    }

    let msa_access = token
        .access_token
        .ok_or_else(|| anyhow!("Missing access_token in Microsoft response"))?;
    let account =
        exchange_msa_to_minecraft(client, &msa_access, token.refresh_token, false).await?;
    Ok(Some(account))
}

pub async fn refresh_microsoft_account(
    client: &Client,
    client_id: &str,
    account: &Account,
) -> Result<Account> {
    if account.kind != AccountKind::Microsoft {
        return Ok(account.clone());
    }
    let now = chrono::Utc::now().timestamp();
    if let Some(exp) = account.expires_at {
        if exp > now + 300 && account.access_token.is_some() {
            return Ok(account.clone());
        }
    }
    let Some(ref refresh_tok) = account.refresh_token else {
        return Ok(account.clone());
    };

    let is_live = account.auth_flow.as_deref() == Some("live") || client_id.trim().is_empty();

    let token: MsaTokenResponse = if is_live {
        client
            .post("https://login.live.com/oauth20_token.srf")
            .form(&[
                ("client_id", LIVE_CLIENT_ID),
                ("refresh_token", refresh_tok.as_str()),
                ("grant_type", "refresh_token"),
                ("redirect_uri", LIVE_REDIRECT_URI),
                ("scope", LIVE_SCOPE),
            ])
            .send()
            .await?
            .json()
            .await?
    } else {
        client
            .post("https://login.microsoftonline.com/consumers/oauth2/v2.0/token")
            .form(&[
                ("grant_type", "refresh_token"),
                ("client_id", client_id.trim()),
                ("refresh_token", refresh_tok.as_str()),
                ("scope", "XboxLive.signin offline_access"),
            ])
            .send()
            .await?
            .json()
            .await?
    };

    let msa_access = token.access_token.ok_or_else(|| {
        anyhow!(
            "Failed to refresh Microsoft token: {}",
            token.error_description.unwrap_or_default()
        )
    })?;

    let mut refreshed = exchange_msa_to_minecraft(
        client,
        &msa_access,
        token.refresh_token.or_else(|| account.refresh_token.clone()),
        is_live,
    )
    .await?;
    refreshed.id = account.id.clone();
    refreshed.created_at = account.created_at;
    Ok(refreshed)
}

async fn exchange_msa_to_minecraft(
    client: &Client,
    msa_access_token: &str,
    refresh_token: Option<String>,
    is_live: bool,
) -> Result<Account> {
    // 1. Authenticate with Xbox Live (Live SDK uses raw token; Azure AD uses d=<token>)
    let primary_ticket = if is_live {
        msa_access_token.to_string()
    } else {
        format!("d={}", msa_access_token)
    };
    let fallback_ticket = if is_live {
        format!("d={}", msa_access_token)
    } else {
        msa_access_token.to_string()
    };

    let mut xbl_http = client
        .post("https://user.auth.xboxlive.com/user/authenticate")
        .json(&json!({
            "Properties": {
                "AuthMethod": "RPS",
                "SiteName": "user.auth.xboxlive.com",
                "RpsTicket": primary_ticket
            },
            "RelyingParty": "http://auth.xboxlive.com",
            "TokenType": "JWT"
        }))
        .send()
        .await?;

    if !xbl_http.status().is_success() {
        xbl_http = client
            .post("https://user.auth.xboxlive.com/user/authenticate")
            .json(&json!({
                "Properties": {
                    "AuthMethod": "RPS",
                    "SiteName": "user.auth.xboxlive.com",
                    "RpsTicket": fallback_ticket
                },
                "RelyingParty": "http://auth.xboxlive.com",
                "TokenType": "JWT"
            }))
            .send()
            .await?;
    }

    let xbl_resp: XblResponse = xbl_http.error_for_status()?.json().await?;

    let user_hash = xbl_resp
        .display_claims
        .xui
        .first()
        .map(|x| x.uhs.clone())
        .ok_or_else(|| anyhow!("Missing Xbox user hash"))?;

    // 2. Authorize XSTS for Minecraft Services
    let xsts_http = client
        .post("https://xsts.auth.xboxlive.com/xsts/authorize")
        .json(&json!({
            "Properties": {
                "SandboxId": "RETAIL",
                "UserTokens": [xbl_resp.token]
            },
            "RelyingParty": "rp://api.minecraftservices.com/",
            "TokenType": "JWT"
        }))
        .send()
        .await?;

    if !xsts_http.status().is_success() {
        let txt = xsts_http.text().await.unwrap_or_default();
        if txt.contains("2148916233") {
            return Err(anyhow!("This Microsoft account does not have an Xbox profile"));
        }
        if txt.contains("2148916238") {
            return Err(anyhow!("Child account requires family consent on xbox.com"));
        }
        return Err(anyhow!("XSTS authorization failed: {}", txt));
    }
    let xsts_resp: XblResponse = xsts_http.json().await?;

    // 3. Exchange XSTS token for Minecraft Services JWT
    let mc_login: McLoginResponse = client
        .post("https://api.minecraftservices.com/authentication/login_with_xbox")
        .json(&json!({
            "identityToken": format!("XBL3.0 x={};{}", user_hash, xsts_resp.token)
        }))
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;

    // 4. Fetch Minecraft Java Profile
    let profile_http = client
        .get("https://api.minecraftservices.com/minecraft/profile")
        .bearer_auth(&mc_login.access_token)
        .send()
        .await?;

    if !profile_http.status().is_success() {
        return Err(anyhow!(
            "No Minecraft Java Edition license found on this Microsoft account"
        ));
    }
    let profile: McProfileResponse = profile_http.json().await?;

    let skin_url = profile
        .skins
        .iter()
        .find(|s| s.state.as_deref() == Some("ACTIVE"))
        .or_else(|| profile.skins.first())
        .map(|s| s.url.clone());

    let formatted_uuid = if profile.id.len() == 32 {
        format!(
            "{}-{}-{}-{}-{}",
            &profile.id[0..8],
            &profile.id[8..12],
            &profile.id[12..16],
            &profile.id[16..20],
            &profile.id[20..32]
        )
    } else {
        profile.id
    };

    Ok(Account {
        id: uuid::Uuid::new_v4().to_string(),
        username: profile.name,
        uuid: formatted_uuid,
        kind: AccountKind::Microsoft,
        auth_flow: Some(if is_live { "live" } else { "azure" }.to_string()),
        access_token: Some(mc_login.access_token),
        refresh_token,
        expires_at: Some(chrono::Utc::now().timestamp() + mc_login.expires_in),
        skin_url,
        created_at: chrono::Utc::now().timestamp(),
    })
}
