// Miruro stream source (sole playback resolver). The public watch page embeds
// every provider as a JS object literal (`tracks:[{track:"ssub"|"sub"|"dub",
// providers:[...]}]`). Each server carries its own Referer/Origin pair and the
// relay forwards that pair so the CDN tier answers. Titles are matched by
// AniList id first, then by exact-title search.
use regex::Regex;
use serde_json::{json, Value};
use std::collections::HashSet;
use std::sync::{Mutex, OnceLock};

pub const BASE: &str = "https://miruro.cx";
const UA: &str = crate::stream::UA_PUBLIC;

fn provider_marker() -> &'static Regex {
    static R: OnceLock<Regex> = OnceLock::new();
    R.get_or_init(|| Regex::new(r"providers:\[").unwrap())
}

fn servers_marker() -> &'static Regex {
    static R: OnceLock<Regex> = OnceLock::new();
    R.get_or_init(|| Regex::new(r"servers:\[").unwrap())
}

fn subtitles_marker() -> &'static Regex {
    static R: OnceLock<Regex> = OnceLock::new();
    R.get_or_init(|| Regex::new(r"subtitles:\[").unwrap())
}

fn stream_url_re() -> &'static Regex {
    static R: OnceLock<Regex> = OnceLock::new();
    R.get_or_init(|| Regex::new(r#"url:"([^"]+)""#).unwrap())
}

/// Inner slice of a bracketed/braced literal starting at `open` (the byte
/// index of `[` or `{`). Skips string literals and escapes.
fn balanced(text: &str, open: usize) -> Option<&str> {
    let bytes = text.as_bytes();
    let opener = *bytes.get(open)?;
    let closer = match opener {
        b'[' => b']',
        b'{' => b'}',
        _ => return None,
    };
    let mut depth = 0usize;
    let mut i = open;
    while i < bytes.len() {
        match bytes[i] {
            b'"' => {
                i += 1;
                while i < bytes.len() && bytes[i] != b'"' {
                    if bytes[i] == b'\\' {
                        i += 1;
                    }
                    i += 1;
                }
            }
            b'[' | b'{' => depth += 1,
            b']' | b'}' => {
                depth = depth.saturating_sub(1);
                if depth == 0 {
                    if bytes[i] != closer {
                        return None;
                    }
                    return text.get(open + 1..i);
                }
            }
            _ => {}
        }
        i += 1;
    }
    None
}

/// Splits an array body into its top-level `{...}` slices.
fn objects(body: &str) -> Vec<&str> {
    let bytes = body.as_bytes();
    let mut out = Vec::new();
    let mut i = 0usize;
    let mut depth = 0usize;
    let mut start = 0usize;
    while i < bytes.len() {
        match bytes[i] {
            b'"' => {
                i += 1;
                while i < bytes.len() && bytes[i] != b'"' {
                    if bytes[i] == b'\\' {
                        i += 1;
                    }
                    i += 1;
                }
            }
            b'{' => {
                if depth == 0 {
                    start = i;
                }
                depth += 1;
            }
            b'}' => {
                depth = depth.saturating_sub(1);
                if depth == 0 {
                    if let Some(slice) = body.get(start..=i) {
                        out.push(slice);
                    }
                }
            }
            _ => {}
        }
        i += 1;
    }
    out
}

fn string_field(block: &str, name: &str) -> Option<String> {
    let pattern = format!(r#"{name}:"((?:\\.|[^"\\])*)""#);
    let regex = Regex::new(&pattern).ok()?;
    regex
        .captures(block)
        .map(|capture| capture[1].replace("\\\"", "\""))
}

/// Header block `{Origin:"...",Referer:"..."}` may be absent or `null`.
fn headers_of(block: &str) -> (Option<String>, Option<String>) {
    static HEADERS_RE: OnceLock<Regex> = OnceLock::new();
    let headers_re = HEADERS_RE.get_or_init(|| Regex::new(r"headers:\{([^}]*)\}").unwrap());
    let Some(capture) = headers_re.captures(block) else {
        return (None, None);
    };
    let body = &capture[1];
    (
        string_field(body, "Referer"),
        string_field(body, "Origin"),
    )
}

fn safe_header(url: Option<String>) -> Option<String> {
    url.filter(|value| {
        (value.starts_with("https://") || value.starts_with("http://"))
            && value.len() <= 300
            && !value.chars().any(|c| c.is_control() || c.is_whitespace())
    })
}

/// `scheme://host[:port]` of a validated Referer, no trailing slash. Some CDN
/// tiers (krussdomi's `st1.*` segment hosts) reject requests that carry only a
/// Referer with a 403 anti-bot page; a browser sends Origin on same-origin
/// segment fetches, so mirror it when Miruro's header block omits it.
fn origin_from_referer(referer: &str) -> Option<String> {
    let parsed = reqwest::Url::parse(referer).ok()?;
    let origin = parsed.origin();
    if origin.is_tuple() {
        Some(origin.ascii_serialization())
    } else {
        None
    }
}

/// One request bounded by its own timeout, independent of the shared client's
/// 25 s ceiling. Returns `None` on non-2xx, network error or timeout.
async fn fetch_once(
    client: &reqwest::Client,
    url: &str,
    referer: Option<&str>,
    origin: Option<&str>,
    timeout_secs: u64,
) -> Option<String> {
    let mut request = client
        .get(url)
        .header("User-Agent", UA)
        .header("Referer", referer.unwrap_or(BASE));
    if let Some(origin) = origin {
        request = request.header("Origin", origin);
    }
    let work = async {
        let response = request.send().await.ok()?;
        if !response.status().is_success() {
            return None;
        }
        response.text().await.ok()
    };
    tokio::time::timeout(std::time::Duration::from_secs(timeout_secs), work)
        .await
        .ok()
        .flatten()
}

/// Page fetch (Miruro watch/search pages) with one retry on transient failure.
async fn fetch_page(
    client: &reqwest::Client,
    url: &str,
    referer: Option<&str>,
    origin: Option<&str>,
) -> Option<String> {
    for attempt in 0..2u64 {
        if attempt > 0 {
            tokio::time::sleep(std::time::Duration::from_millis(250)).await;
        }
        if let Some(text) = fetch_once(client, url, referer, origin, 12).await {
            return Some(text);
        }
    }
    None
}

/// Single short probe for candidate mirrors, subtitle files and HLS ladders.
/// Dead mirrors are common (several rotate per week); waiting the full client
/// timeout for each one made one play press take over a minute.
async fn probe_page(
    client: &reqwest::Client,
    url: &str,
    referer: Option<&str>,
    origin: Option<&str>,
) -> Option<String> {
    fetch_once(client, url, referer, origin, 6).await
}

/// Total duration of an HLS ladder, in seconds, fetched with the server's
/// own Referer/Origin. This is what separates a live copy from a removed
/// upload's truncated preview.
async fn ladder_duration(
    client: &reqwest::Client,
    url: &str,
    referer: Option<&str>,
    origin: Option<&str>,
) -> Option<u64> {
    static EXTINF_RE: OnceLock<Regex> = OnceLock::new();
    let extinf = EXTINF_RE.get_or_init(|| Regex::new(r"#EXTINF:([0-9.]+)").unwrap());

    let mut playlist = probe_page(client, url, referer, origin).await?;
    if !playlist.starts_with("#EXTM3U") {
        return None;
    }
    if playlist.contains("#EXT-X-STREAM-INF") {
        let relative = playlist
            .lines()
            .map(str::trim)
            .find(|line| !line.is_empty() && !line.starts_with('#'))?;
        let variant = reqwest::Url::parse(url).ok()?.join(relative).ok()?.to_string();
        playlist = probe_page(client, &variant, referer, origin).await?;
        if !playlist.starts_with("#EXTM3U") {
            return None;
        }
    }
    let mut total = 0.0f64;
    let mut count = 0u32;
    for capture in extinf.captures_iter(&playlist) {
        if let Ok(seconds) = capture[1].parse::<f64>() {
            total += seconds;
            count += 1;
        }
    }
    if count > 0 && total > 0.0 {
        Some(total.round() as u64)
    } else {
        None
    }
}

async fn show_id(client: &reqwest::Client, anilist_id: i64, title: &str) -> Option<String> {
    static CACHE: OnceLock<Mutex<std::collections::HashMap<i64, String>>> = OnceLock::new();
    let cache = CACHE.get_or_init(|| Mutex::new(std::collections::HashMap::new()));
    if anilist_id > 0 {
        if let Ok(guard) = cache.lock() {
            if let Some(hit) = guard.get(&anilist_id) {
                return Some(hit.clone());
            }
        }
    }
    let query = urlencoding::encode(title);
    for url in [
        format!("{BASE}/search?q={query}"),
        format!("{BASE}/search?q={query}&type=ANIME"),
    ] {
        let Some(html) = fetch_page(client, &url, None, None).await else {
            continue;
        };
        let exact = if anilist_id > 0 {
            let pattern = format!(
                r#"\{{id:"([A-Za-z0-9_\-]+)",external_ids:\{{[^}}]*anilist:\["{anilist_id}"\]"#
            );
            Regex::new(&pattern)
                .ok()
                .and_then(|regex| regex.captures(&html))
                .map(|capture| capture[1].to_string())
        } else {
            None
        };
        // No AniList id supplied (or the search page omits external ids):
        // take the top hit for the title query.
        let found = exact.or_else(|| {
            Regex::new(r#"(?:\{|,)id:"([A-Za-z0-9_\-]+)",external_ids:"#)
                .ok()
                .and_then(|regex| regex.captures(&html))
                .map(|capture| capture[1].to_string())
        });
        if let Some(id) = found {
            if anilist_id > 0 {
                if let Ok(mut guard) = cache.lock() {
                    guard.insert(anilist_id, id.clone());
                }
            }
            return Some(id);
        }
    }
    None
}

#[derive(Clone)]
struct Subtitle {
    url: String,
    label: String,
    lang: String,
    default: bool,
}

#[derive(Clone)]
struct Server {
    url: String,
    referer: Option<String>,
    origin: Option<String>,
}

struct Provider {
    servers: Vec<Server>,
    subtitles: Vec<Subtitle>,
}

fn collect_subtitles(block: &str, out: &mut Vec<Subtitle>) {
    for found in subtitles_marker().find_iter(block) {
        let open = found.start() + found.as_str().len() - 1;
        let Some(body) = balanced(block, open) else {
            continue;
        };
        for entry in objects(body) {
            let Some(file) = string_field(entry, "file") else {
                continue;
            };
            if !file.starts_with("https://") {
                continue;
            }
            // <track> only renders WebVTT. Miruro's ASS sidecars are often
            // served with a .jpeg extension; skip anything not VTT.
            let format = string_field(entry, "format").unwrap_or_default();
            if !(file.contains(".vtt") || format.eq_ignore_ascii_case("vtt")) {
                continue;
            }
            let label = string_field(entry, "label").unwrap_or_else(|| "Subtitles".to_string());
            let lang = string_field(entry, "language").unwrap_or_default();
            let default = entry.contains("default:true");
            out.push(Subtitle {
                url: file,
                label,
                lang,
                default,
            });
        }
    }
}

/// Pulls all playable HLS servers and usable (WebVTT) subtitles out of one
/// track block.
fn parse_track(track_block: &str) -> Vec<Provider> {
    let Some(found) = provider_marker().find(track_block) else {
        return Vec::new();
    };
    let open = found.start() + found.as_str().len() - 1;
    let Some(body) = balanced(track_block, open) else {
        return Vec::new();
    };

    let mut out = Vec::new();
    for provider in objects(body) {
        let mut servers = Vec::new();
        if let Some(found) = servers_marker().find(provider) {
            let servers_open = found.start() + found.as_str().len() - 1;
            if let Some(servers_body) = balanced(provider, servers_open) {
                for server in objects(servers_body) {
                    let (referer, origin) = headers_of(server);
                    let referer = safe_header(referer);
                    let origin = safe_header(origin).or_else(|| {
                        referer
                            .as_deref()
                            .and_then(origin_from_referer)
                            .and_then(|value| safe_header(Some(value)))
                    });
                    for capture in stream_url_re().captures_iter(server) {
                        let url = capture[1].replace("\\/", "/");
                        if url.starts_with("https://") && url.contains(".m3u8") {
                            servers.push(Server {
                                url,
                                referer: referer.clone(),
                                origin: origin.clone(),
                            });
                        }
                    }
                }
            }
        }
        let mut subtitles = Vec::new();
        collect_subtitles(provider, &mut subtitles);
        out.push(Provider { servers, subtitles });
    }
    out
}

/// Track blocks by name from the embedded `tracks:[...]` array.
fn tracks_of(page: &str) -> Vec<(String, String)> {
    static TRACKS_RE: OnceLock<Regex> = OnceLock::new();
    let tracks_re = TRACKS_RE.get_or_init(|| Regex::new(r"tracks:\[").unwrap());
    let Some(found) = tracks_re.find(page) else {
        return Vec::new();
    };
    let open = found.start() + found.as_str().len() - 1;
    let Some(body) = balanced(page, open) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for entry in objects(body) {
        let Some(kind) = string_field(entry, "track") else {
            continue;
        };
        out.push((kind, entry.to_string()));
    }
    out
}

async fn first_playable(
    client: &reqwest::Client,
    providers: &[Provider],
    floor: u64,
) -> Option<(String, Option<String>, Option<String>)> {
    for provider in providers {
        for server in &provider.servers {
            let Some(duration) = ladder_duration(
                client,
                &server.url,
                server.referer.as_deref(),
                server.origin.as_deref(),
            )
            .await
            else {
                continue;
            };
            if duration >= floor {
                return Some((
                    server.url.clone(),
                    server.referer.clone(),
                    server.origin.clone(),
                ));
            }
        }
    }
    None
}

async fn usable_subtitles(client: &reqwest::Client, providers: &[Provider]) -> Vec<Value> {
    let mut out: Vec<Value> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    for provider in providers {
        // Subtitles ride the provider's CDN context; reuse the first server's
        // headers so hop/krussdomi lists answer.
        let referer = provider
            .servers
            .first()
            .and_then(|server| server.referer.clone());
        let origin = provider
            .servers
            .first()
            .and_then(|server| server.origin.clone());
        for subtitle in &provider.subtitles {
            if !seen.insert(subtitle.url.clone()) {
                continue;
            }
            let Some(body) = probe_page(
                client,
                &subtitle.url,
                referer.as_deref(),
                origin.as_deref(),
            )
            .await
            else {
                continue;
            };
            if !body.trim_start().starts_with("WEBVTT") {
                continue;
            }
            let id = if subtitle.lang.starts_with("en") {
                "en".to_string()
            } else if subtitle.lang.is_empty() {
                match out.len() {
                    0 => "en".to_string(),
                    n => format!("trk-{n}"),
                }
            } else {
                subtitle.lang.clone()
            };
            if out.iter().any(|entry| entry["id"] == Value::String(id.clone())) {
                continue;
            }
            out.push(json!({
                "id": id,
                "label": subtitle.label,
                "url": subtitle.url,
                "referer": referer,
                "origin": origin,
                "default": subtitle.default || id == "en",
            }));
        }
    }
    out
}

/// Miruro fallback. Returns `None` when the title, episode, or track is not
/// available so the caller can surface the honest per-source message.
pub async fn resolve(
    client: &reqwest::Client,
    anilist_id: Option<i64>,
    titles: &[String],
    episode: u32,
    mode: &str,
    expected_secs: u64,
) -> Option<Value> {
    let title = titles.first()?;
    let id = show_id(client, anilist_id.unwrap_or(0), title).await?;
    let url = format!("{BASE}/watch/{id}/x?ep={episode}");
    let page = fetch_page(client, &url, None, None).await?;
    let tracks = tracks_of(&page);
    if tracks.is_empty() {
        return None;
    }

    let floor = if expected_secs >= 600 {
        (expected_secs * 2 / 5).max(150)
    } else if expected_secs > 0 {
        (expected_secs * 2 / 5).max(30)
    } else {
        90
    };

    let want_dub = mode.eq_ignore_ascii_case("dub");
    let order: &[(&str, bool)] = if want_dub {
        &[("dub", false), ("ssub", true), ("sub", true)]
    } else {
        &[("ssub", false), ("sub", false)]
    };

    // First look for a server that actually ships WebVTT subtitles (ssub
    // then hardsub). Only if none does, fall back to a bare video stream —
    // softsub tiers sometimes carry ASS-only captions we cannot render.
    for require_subs in [true, false] {
        for (wanted, dub_fallback) in order {
            let Some((_, block)) = tracks.iter().find(|(kind, _)| kind == wanted) else {
                continue;
            };
            let providers = parse_track(block);
            if require_subs {
                for provider in &providers {
                    let subtitles = usable_subtitles(client, std::slice::from_ref(provider)).await;
                    if subtitles.is_empty() {
                        continue;
                    }
                    let Some((file, referer, origin)) = first_playable(client, std::slice::from_ref(provider), floor).await else {
                        continue;
                    };
                    return Some(json!({
                        "file": file,
                        "referer": referer,
                        "origin": origin,
                        "mode": if *wanted == "dub" { "dub" } else { "sub" },
                        "dubFallback": *dub_fallback,
                        "slug": id,
                        "source": "miruro",
                        "tracks": subtitles,
                    }));
                }
            } else {
                let Some((file, referer, origin)) = first_playable(client, &providers, floor).await else {
                    continue;
                };
                let subtitles = usable_subtitles(client, &providers).await;
                return Some(json!({
                    "file": file,
                    "referer": referer,
                    "origin": origin,
                    "mode": if *wanted == "dub" { "dub" } else { "sub" },
                    "dubFallback": *dub_fallback,
                    "slug": id,
                    "source": "miruro",
                    "tracks": subtitles,
                }));
            }
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_balanced_objects() {
        let sample = r#"tracks:[{track:"ssub",providers:[{provider:"hop",servers:[{server:"Vid",headers:{Referer:"https://krussdomi.com/"},streams:[{url:"https://hls.krussdomi.com/manifest/x/master.m3u8",format:"hls"}]}],subtitles:[{language:"eng",label:"English",file:"https://subst.krussdomi.com/x/y.vtt",format:"vtt",default:true}]}]}]"#;
        let tracks = tracks_of(sample);
        assert_eq!(tracks.len(), 1);
        assert_eq!(tracks[0].0, "ssub");
        let providers = parse_track(&tracks[0].1);
        assert_eq!(providers.len(), 1);
        assert_eq!(providers[0].servers.len(), 1);
        assert_eq!(
            providers[0].servers[0].url,
            "https://hls.krussdomi.com/manifest/x/master.m3u8"
        );
        assert_eq!(providers[0].servers[0].referer.as_deref(), Some("https://krussdomi.com/"));
        // No Origin in the header block: mirrored from the Referer so the
        // krussdomi segment hosts do not answer with a 403 page.
        assert_eq!(providers[0].servers[0].origin.as_deref(), Some("https://krussdomi.com"));
        assert_eq!(providers[0].subtitles.len(), 1);
        assert_eq!(providers[0].subtitles[0].lang, "eng");
    }

    #[test]
    fn explicit_origin_wins_over_referer() {
        let sample = r#"tracks:[{track:"ssub",providers:[{provider:"sun",servers:[{server:"Vault",headers:{Origin:"https://ultracloud.cc",Referer:"https://ultracloud.cc/"},streams:[{url:"https://vault.example/x/master.m3u8",format:"hls"}]}]}]}]"#;
        let tracks = tracks_of(sample);
        let providers = parse_track(&tracks[0].1);
        assert_eq!(providers[0].servers[0].origin.as_deref(), Some("https://ultracloud.cc"));
        assert_eq!(origin_from_referer("https://ultracloud.cc/").as_deref(), Some("https://ultracloud.cc"));
        assert_eq!(origin_from_referer("https://hls.krussdomi.com/manifest/x").as_deref(), Some("https://hls.krussdomi.com"));
        assert_eq!(origin_from_referer("not a url"), None);
    }

    // Live check — `cargo test --lib live_miruro -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn live_miruro_fills_gogo_holes() {
        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(40))
            .build()
            .expect("client");
        for (id, title, episode) in [
            (1535i64, "Death Note", 1u32),
            (21459, "My Hero Academia", 1),
            (21, "ONE PIECE", 777),
        ] {
            let titles = vec![title.to_string()];
            let value = tauri::async_runtime::block_on(resolve(
                &client,
                Some(id),
                &titles,
                episode,
                "sub",
                1380,
            ))
            .unwrap_or_else(|| panic!("{title} ep {episode} should resolve on Miruro"));
            let file = value["file"].as_str().unwrap_or("");
            assert!(file.starts_with("https://"), "file was {file}");
            let tracks = value["tracks"].as_array().cloned().unwrap_or_default();
            eprintln!(
                "{title} ep {episode} -> {} tracks={} first={}",
                &file[file.len().saturating_sub(46)..],
                tracks.len(),
                tracks.first().map(|t| t.to_string()).unwrap_or_default()
            );
            assert!(value["referer"].is_string() || value["referer"].is_null());
        }
        let by_title = tauri::async_runtime::block_on(resolve(
            &client,
            None,
            &["Death Note".to_string()],
            2,
            "sub",
            1380,
        ));
        assert!(by_title.is_some(), "title-only lookup should resolve Death Note ep 2");
    }

    #[test]
    fn skips_ass_sidecars() {
        let sample = r#"providers:[{provider:"sun",servers:[],subtitles:[{language:"en",label:"English (Full ASS)",file:"https://cdn.example/a/123.jpeg",format:"ass"}]}]"#;
        let providers = parse_track(sample);
        assert!(providers[0].subtitles.is_empty());
    }
}
