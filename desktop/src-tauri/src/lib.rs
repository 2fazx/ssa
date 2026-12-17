mod anilist;
mod engine;
mod miruro;
mod proxy;
mod stream;
mod vault;

use serde::Serialize;
use std::fs;
use std::path::PathBuf;
use std::time::Duration;
use tauri::Manager;

const MAX_STATE_BYTES: u64 = 8 * 1024 * 1024;
const MAX_IMAGE_BYTES: usize = 12 * 1024 * 1024;
const MAX_REDIRECTS: usize = 5;

#[derive(Clone, Serialize)]
pub struct RelayState {
    base: String,
    token: String,
}

#[derive(Serialize)]
pub struct AppInfo {
    version: String,
    relay_base: String,
    relay_token: String,
    relay_ready: bool,
    state_path: String,
}

fn app_data_dir() -> PathBuf {
    match std::env::var_os("APPDATA") {
        Some(base) if !base.is_empty() => PathBuf::from(base).join("SSA"),
        _ => std::env::temp_dir().join("SSA"),
    }
}

fn state_path() -> PathBuf {
    app_data_dir().join("desktop-state.json")
}

fn pictures_dir() -> PathBuf {
    match std::env::var_os("USERPROFILE") {
        Some(home) if !home.is_empty() => PathBuf::from(home).join("Pictures").join("SSA"),
        _ => app_data_dir().join("shares"),
    }
}

pub(crate) fn hex(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        out.push_str(&format!("{b:02x}"));
    }
    out
}

/// Fill `bytes` from the OS CSPRNG (RtlGenRandom). Falls back to mixed
/// process/time entropy only if the system call fails.
pub(crate) fn random_bytes(bytes: &mut [u8]) {
    if bytes.is_empty() {
        return;
    }
    #[cfg(windows)]
    {
        #[link(name = "advapi32")]
        extern "system" {
            fn SystemFunction036(buffer: *mut u8, length: u32) -> u8;
        }
        let ok = unsafe { SystemFunction036(bytes.as_mut_ptr(), bytes.len() as u32) } != 0;
        if ok {
            return;
        }
    }
    fallback_entropy(bytes);
}

/// 256-bit per-launch relay token from the OS CSPRNG.
fn random_token() -> String {
    let mut bytes = [0u8; 32];
    random_bytes(&mut bytes);
    hex(&bytes)
}

fn fallback_entropy(bytes: &mut [u8]) {
    use std::collections::hash_map::RandomState;
    use std::hash::{BuildHasher, Hasher};
    use std::time::{SystemTime, UNIX_EPOCH};

    let mut hasher = RandomState::new().build_hasher();
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    hasher.write_u128(now);
    hasher.write_u32(std::process::id());
    hasher.write_usize(bytes.as_ptr() as usize);
    let a = hasher.finish().to_le_bytes();
    let first = bytes.len().min(8);
    bytes[..first].copy_from_slice(&a[..first]);
    let mut offset = first;
    while offset < bytes.len() {
        hasher.write(&a);
        let next = hasher.finish().to_le_bytes();
        let take = (bytes.len() - offset).min(8);
        bytes[offset..offset + take].copy_from_slice(&next[..take]);
        offset += take;
    }
}

fn build_relay() -> RelayState {
    let token = random_token();
    let client = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(30))
        .connect_timeout(Duration::from_secs(10))
        .pool_max_idle_per_host(8)
        .user_agent("SSA-Desktop/1.0 (stream relay)")
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() >= MAX_REDIRECTS {
                attempt.stop()
            } else if proxy::validate_target(attempt.url().as_str()).is_ok() {
                attempt.follow()
            } else {
                attempt.stop()
            }
        }))
        .build();

    let client = match client {
        Ok(client) => client,
        Err(error) => {
            eprintln!("ssa: relay client: {error}");
            return RelayState {
                base: String::new(),
                token,
            };
        }
    };

    match proxy::start(client, token.clone()) {
        Ok(base) => RelayState { base, token },
        Err(error) => {
            eprintln!("ssa: relay failed to start: {error}");
            RelayState {
                base: String::new(),
                token,
            }
        }
    }
}

#[tauri::command]
fn app_info(relay: tauri::State<'_, RelayState>) -> AppInfo {
    AppInfo {
        version: env!("CARGO_PKG_VERSION").to_string(),
        relay_base: relay.base.clone(),
        relay_token: relay.token.clone(),
        relay_ready: !relay.base.is_empty(),
        state_path: state_path().to_string_lossy().to_string(),
    }
}

/// Loads the persisted library / history / prefs JSON. `None` on first run.
#[tauri::command]
fn state_load() -> Result<Option<String>, String> {
    let path = state_path();
    let meta = match fs::metadata(&path) {
        Ok(meta) => meta,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(format!("could not read state: {error}")),
    };
    if !meta.is_file() {
        return Err("state path is not a file".to_string());
    }
    if meta.len() > MAX_STATE_BYTES {
        return Err("state file too large".to_string());
    }
    let text = fs::read_to_string(&path).map_err(|e| format!("could not read state: {e}"))?;
    if text.trim().is_empty() {
        return Ok(None);
    }
    match serde_json::from_str::<serde_json::Value>(&text) {
        Ok(value) if value.is_object() => Ok(Some(text)),
        Ok(_) => Err("state file must be a JSON object".to_string()),
        Err(_) => Err("state file is not valid JSON".to_string()),
    }
}

/// Atomically writes the state JSON (temp file + rename) so a crash mid-save
/// never leaves a truncated file behind.
#[tauri::command]
fn state_save(json: String) -> Result<(), String> {
    if json.len() as u64 > MAX_STATE_BYTES {
        return Err("state file too large".to_string());
    }
    let parsed: serde_json::Value =
        serde_json::from_str(&json).map_err(|_| "state must be valid JSON".to_string())?;
    if !parsed.is_object() {
        return Err("state must be a JSON object".to_string());
    }
    let path = state_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("could not create data folder: {e}"))?;
    }
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, json.as_bytes()).map_err(|e| format!("could not write state: {e}"))?;
    fs::rename(&tmp, &path).map_err(|e| format!("could not replace state: {e}"))?;
    Ok(())
}

fn safe_png_name(file_name: &str) -> String {
    let cleaned: String = file_name
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_' || *c == '.')
        .take(80)
        .collect::<String>()
        .trim_start_matches('.')
        .to_string();
    let stem = cleaned.strip_suffix(".png").unwrap_or(&cleaned);
    if stem.is_empty() {
        "ssa-share.png".to_string()
    } else {
        format!("{stem}.png")
    }
}

/// Saves a rendered PNG (data URL from the share sheet canvas) to Pictures\SSA.
#[tauri::command]
fn save_png(data_url: String, file_name: String) -> Result<String, String> {
    use base64::Engine;
    let encoded = data_url
        .strip_prefix("data:image/png;base64,")
        .ok_or_else(|| "expected a PNG data URL".to_string())?;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(encoded)
        .map_err(|e| format!("invalid image data: {e}"))?;
    if bytes.len() > MAX_IMAGE_BYTES {
        return Err("image too large".to_string());
    }
    let pictures = pictures_dir();
    fs::create_dir_all(&pictures).map_err(|e| format!("could not create Pictures folder: {e}"))?;
    let target = pictures.join(safe_png_name(&file_name));
    fs::write(&target, &bytes).map_err(|e| format!("could not save image: {e}"))?;
    Ok(target.to_string_lossy().to_string())
}

/// Reveals a file or folder in Explorer, limited to SSA-owned locations.
#[tauri::command]
fn reveal_path(path: String) -> Result<(), String> {
    let target = fs::canonicalize(&path).map_err(|_| "path does not exist".to_string())?;
    let data_dir = fs::canonicalize(app_data_dir()).map_err(|_| "save folder not created yet".to_string())?;
    let pictures = fs::canonicalize(pictures_dir()).ok();

    let inside_data = target.starts_with(&data_dir);
    let inside_pictures = pictures
        .as_ref()
        .map(|dir| target.starts_with(dir))
        .unwrap_or(false);
    if !inside_data && !inside_pictures {
        return Err("path is outside SSA data folders".to_string());
    }

    let arg = format!("/select,\"{}\"", target.to_string_lossy());
    std::process::Command::new("explorer.exe")
        .arg(arg)
        .spawn()
        .map_err(|e| format!("could not open Explorer: {e}"))?;
    Ok(())
}

pub fn run() {
    let relay = build_relay();
    let anilist_state = anilist::AppState::new(relay.base.clone(), relay.token.clone());

    tauri::Builder::default()
        .manage(relay)
        .manage(anilist_state)
        .invoke_handler(tauri::generate_handler![
            app_info,
            state_load,
            state_save,
            save_png,
            reveal_path,
            anilist::home,
            anilist::search,
            anilist::media_detail,
            anilist::airing_schedule,
            anilist::resolve_stream,
            vault::pin_make,
            vault::pin_check,
            engine::taste_engine,
            engine::search_rank
        ])
        .setup(|app| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.set_title("SSA — Free anime. Zero ads.");
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("SSA desktop failed to start");
}

#[cfg(test)]
mod tests {
    use super::safe_png_name;

    #[test]
    fn png_names_are_confined() {
        assert_eq!(safe_png_name("share.png"), "share.png");
        assert_eq!(safe_png_name("../../evil.exe"), "evil.exe.png");
        assert_eq!(safe_png_name("..\\..\\x"), "x.png");
        assert_eq!(safe_png_name("..."), "ssa-share.png");
        assert_eq!(safe_png_name(""), "ssa-share.png");
        assert_eq!(safe_png_name("a/b\\c.png"), "abc.png");
    }
}
