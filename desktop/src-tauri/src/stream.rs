// Legacy gogoanime/megaplay resolver. Kept for its parity/live tests; it is
// not on the playback path because megaplay ids are recycled between shows.
#![allow(dead_code)]

use aes::Aes256;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use cbc::cipher::{block_padding::Pkcs7, BlockDecryptMut, KeyIvInit};
use regex::Regex;
use serde_json::{json, Value};
use std::sync::OnceLock;

pub const UA_PUBLIC: &str = UA;
const UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
const GOGO: &str = "https://www1.gogoanimes.fi";
const SOURCE_KEY: &str = "i?LMTAx0Q6,:}50U";
const SOURCE_IV: &str = "W0;27ToaUpl_P%'c";
pub const PLAYER_REFERER: &str = "https://megaplay.buzz/";

type Aes256CbcDec = cbc::Decryptor<Aes256>;

fn pad(input: &str, len: usize) -> Vec<u8> {
    let mut out = vec![0u8; len];
    let bytes = input.as_bytes();
    let n = bytes.len().min(len);
    out[..n].copy_from_slice(&bytes[..n]);
    out
}

fn decrypt_sources(enc: &str) -> Result<Value, String> {
    let raw = URL_SAFE_NO_PAD
        .decode(enc.trim())
        .map_err(|e| format!("payload decode: {e}"))?;

    let key = pad(SOURCE_KEY, 32);
    let iv = pad(SOURCE_IV, 16);

    let mut buffer = raw;
    let plain = Aes256CbcDec::new(key.as_slice().into(), iv.as_slice().into())
        .decrypt_padded_mut::<Pkcs7>(&mut buffer)
        .map_err(|_| "source decrypt failed".to_string())?;

    let text = String::from_utf8(plain.to_vec()).map_err(|e| format!("utf8: {e}"))?;
    serde_json::from_str(&text).map_err(|e| format!("payload json: {e}"))
}

fn slugify(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut dash = false;
    for ch in input.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
            dash = false;
        } else if !dash && !out.is_empty() {
            out.push('-');
            dash = true;
        }
    }
    while out.ends_with('-') {
        out.pop();
    }
    out
}

async fn get_text(client: &reqwest::Client, url: &str) -> Result<String, String> {
    let mut last = String::from("gogo request failed");
    for attempt in 0..3u64 {
        if attempt > 0 {
            tokio::time::sleep(std::time::Duration::from_millis(350 * attempt)).await;
        }
        let response = match client
            .get(url)
            .header("Referer", GOGO)
            .header("User-Agent", UA)
            .send()
            .await
        {
            Ok(response) => response,
            Err(error) => {
                last = format!("request {url}: {error}");
                continue;
            }
        };
        let status = response.status();
        let body = response.text().await.unwrap_or_default();
        if status.is_success() {
            return Ok(body);
        }
        last = format!("gogo {status}");
        // Only 5xx / 429 are worth another edge.
        if !(status.is_server_error() || status.as_u16() == 429) {
            break;
        }
    }
    Err(last)
}

async fn get_json(client: &reqwest::Client, url: &str) -> Result<Value, String> {
    let mut last = String::from("sources request failed");
    for attempt in 0..3u64 {
        if attempt > 0 {
            tokio::time::sleep(std::time::Duration::from_millis(300 * attempt)).await;
        }
        let response = match client
            .get(url)
            .header("Referer", PLAYER_REFERER)
            .header("Origin", "https://megaplay.buzz")
            .header("X-Requested-With", "XMLHttpRequest")
            .header("User-Agent", UA)
            .send()
            .await
        {
            Ok(response) => response,
            Err(error) => {
                last = format!("request sources: {error}");
                continue;
            }
        };
        let status = response.status();
        let body = response.text().await.unwrap_or_default();
        if status.is_success() {
            return serde_json::from_str(&body).map_err(|e| format!("sources json: {e}"));
        }
        last = format!("sources {status}");
        if !(status.is_server_error() || status.as_u16() == 429) {
            break;
        }
    }
    Err(last)
}

fn parse_slugs(html: &str) -> Vec<String> {
    static SLUG_RE: OnceLock<Regex> = OnceLock::new();
    let re = SLUG_RE.get_or_init(|| Regex::new(r#"href="/category/([a-zA-Z0-9\-]+)""#).unwrap());
    let mut seen: Vec<String> = Vec::new();
    for capture in re.captures_iter(html) {
        let slug = capture[1].to_string();
        if !seen.contains(&slug) {
            seen.push(slug);
        }
    }
    seen
}

fn extra_content(rest: &str) -> bool {
    static EXTRA_RE: OnceLock<Regex> = OnceLock::new();
    let re = EXTRA_RE.get_or_init(|| {
        Regex::new(
            r"(^|-)(movie|film|ova|oad|special|recap|picture|final|season|part|arc|i-am|more|you-re|[2-9](nd|rd|th)|[1-9])",
        )
        .unwrap()
    });
    re.is_match(rest)
}

fn score_slug(slug: &str, target: &str) -> i32 {
    if target.is_empty() {
        return 0;
    }
    if slug == target {
        return 100;
    }

    // Candidate is a clean prefix of what we asked for, e.g. "solo-leveling" for "solo-leveling-season-2".
    if let Some(rest) = target.strip_prefix(slug).and_then(|r| r.strip_prefix('-')) {
        let _ = rest;
        return 72;
    }

    // Candidate extends what we asked for, e.g. "solo-leveling" -> "solo-leveling-dub".
    if let Some(rest) = slug.strip_prefix(target).and_then(|r| r.strip_prefix('-')) {
        if extra_content(rest) {
            return 6;
        }
        if rest == "dub" {
            return 40;
        }
        return 6;
    }

    if slug.contains(target) {
        return 24;
    }

    let first_word = target.split('-').next().unwrap_or("");
    if !first_word.is_empty() && slug.starts_with(first_word) {
        return 8;
    }

    0
}

fn title_variants(title: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut push = |value: &str| {
        let trimmed = value.trim().trim_end_matches(['.', ',', '!', '?']).trim();
        if trimmed.chars().any(|ch| ch.is_ascii_alphanumeric())
            && !out.iter().any(|known| known.eq_ignore_ascii_case(trimmed))
        {
            out.push(trimmed.to_string());
        }
    };

    push(title);

    if let Some((head, _)) = title.split_once(':') {
        push(head);
    }
    if let Some(head) = title.split(" - ").next() {
        push(head);
    }
    if let Some(stripped) = title.strip_prefix("The ").or_else(|| title.strip_prefix("the ")) {
        push(stripped);
    }
    if let (Some(open), Some(close)) = (title.find('('), title.rfind(')')) {
        if close > open {
            let mut without = String::with_capacity(title.len());
            without.push_str(&title[..open]);
            without.push_str(&title[close + 1..]);
            push(&without);
        }
    }

    out
}

async fn find_category(
    client: &reqwest::Client,
    titles: &[String],
    want_dub: bool,
) -> Result<String, String> {
    static SLUG_CACHE: OnceLock<std::sync::Mutex<std::collections::HashMap<String, String>>> =
        OnceLock::new();
    let cache = SLUG_CACHE.get_or_init(|| std::sync::Mutex::new(std::collections::HashMap::new()));

    let mut queries: Vec<String> = Vec::new();
    for title in titles.iter().map(|value| value.trim()).filter(|value| !value.is_empty()) {
        for variant in title_variants(title) {
            if !queries.iter().any(|known| known.eq_ignore_ascii_case(&variant)) {
                queries.push(variant);
            }
        }
    }

    if queries.is_empty() {
        return Err("no title to look up".to_string());
    }

    let key = format!(
        "{}|{}",
        queries.join("|").to_lowercase(),
        want_dub
    );

    if let Ok(guard) = cache.lock() {
        if let Some(hit) = guard.get(&key) {
            return Ok(hit.clone());
        }
    }

    let mut best: Option<(i32, String)> = None;

    for (index, query) in queries.iter().enumerate() {
        let target = slugify(query);
        if target.is_empty() {
            continue;
        }

        let encoded = urlencoding::encode(query.as_str());
        let html = match get_text(client, &format!("{GOGO}/search.html?keyword={encoded}")).await {
            Ok(html) => html,
            Err(_) => continue,
        };

        for slug in parse_slugs(&html) {
            let is_dub = slug.contains("dub");
            if is_dub != want_dub {
                continue;
            }
            let mut score = score_slug(&slug, &target);
            // A partial hit on the full title usually means a spin-off or another season.
            if index == 0 && score == 24 {
                score = 10;
            }
            if score > 0 && best.as_ref().map(|(top, _)| score > *top).unwrap_or(true) {
                best = Some((score, slug));
            }
        }

        if best.as_ref().map(|(score, _)| *score >= 100).unwrap_or(false) {
            break;
        }
    }

    match best {
        Some((score, slug)) if score >= 12 => {
            if let Ok(mut guard) = cache.lock() {
                guard.insert(key, slug.clone());
            }
            Ok(slug)
        }
        _ => Err(format!(
            "no gogoanime match for \"{}\"",
            titles.first().cloned().unwrap_or_default()
        )),
    }
}

async fn sources_for(client: &reqwest::Client, embed_url: &str) -> Result<Value, String> {
    static ID_RE: OnceLock<Regex> = OnceLock::new();
    let id_re = ID_RE.get_or_init(|| Regex::new(r"/stream/[a-z0-9\-]+/([0-9]+)/").unwrap());
    let episode_id = id_re
        .captures(embed_url)
        .map(|capture| capture[1].to_string())
        .ok_or_else(|| "stream id missing".to_string())?;

    let payload = get_json(
        client,
        &format!(
            "https://megaplay.buzz/stream/getSources?id={episode_id}&platform=OTHER&st=other"
        ),
    )
    .await?;

    // The encrypted blob carries only the file URL; tracks, intro and outro
    // stay in the plaintext envelope.
    let data = match payload.get("enc").and_then(Value::as_str) {
        Some(enc) => decrypt_sources(enc)?,
        None => payload.clone(),
    };

    let file = data
        .get("file")
        .and_then(Value::as_str)
        .or_else(|| payload.get("file").and_then(Value::as_str))
        .ok_or_else(|| "no stream file in payload".to_string())?;

    let tracks = payload
        .get("tracks")
        .or_else(|| data.get("tracks"))
        .and_then(Value::as_array)
        .map(|list| {
            list.iter()
                .filter(|track| track.get("kind").and_then(Value::as_str) == Some("captions"))
                .filter_map(|track| {
                    let url = track.get("file").and_then(Value::as_str).unwrap_or("");
                    if url.is_empty() {
                        return None;
                    }
                    Some(json!({
                        "url": url,
                        "label": track.get("label").and_then(Value::as_str).unwrap_or("Subtitles"),
                        "default": track.get("default").and_then(Value::as_bool).unwrap_or(true),
                    }))
                })
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();

    Ok(json!({
        "file": file,
        "tracks": tracks,
        "intro": payload.get("intro").cloned().or_else(|| data.get("intro").cloned()),
        "outro": payload.get("outro").cloned().or_else(|| data.get("outro").cloned()),
        "referer": PLAYER_REFERER,
    }))
}

fn collapse_doubles(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut prev: Option<char> = None;
    for ch in input.chars() {
        if Some(ch) != prev {
            out.push(ch);
        }
        prev = Some(ch);
    }
    out
}

fn candidate_slugs(titles: &[String], want_dub: bool) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut push = |slug: String| {
        if !slug.is_empty() && !out.contains(&slug) {
            out.push(slug);
        }
    };

    for title in titles.iter().map(|value| value.trim()).filter(|value| !value.is_empty()) {
        for variant in title_variants(title) {
            let base = slugify(&variant);
            if base.is_empty() {
                continue;
            }
            if want_dub {
                push(format!("{base}-dub"));
                push(base);
            } else {
                push(base.clone());
                let collapsed = collapse_doubles(&base);
                if collapsed != base {
                    push(collapsed);
                }
            }
        }
    }

    out.truncate(10);
    out
}

async fn fetch_playlist(client: &reqwest::Client, url: &str) -> Option<String> {
    for attempt in 0..3u64 {
        if attempt > 0 {
            tokio::time::sleep(std::time::Duration::from_millis(250 * attempt)).await;
        }
        let response = client
            .get(url)
            .header("Referer", PLAYER_REFERER)
            .header("User-Agent", UA)
            .send()
            .await
            .ok()?;
        if response.status().is_success() {
            return response.text().await.ok();
        }
    }
    None
}

// Removed uploads still answer getSources with a truncated preview (12-16
// segments, ~90s) while every page render says "Error". The only reliable
// signal is the media playlist's total duration.
async fn hls_duration(client: &reqwest::Client, file: &str) -> Option<u64> {
    let mut playlist = fetch_playlist(client, file).await?;
    if playlist.contains("#EXT-X-STREAM-INF") {
        let relative = playlist
            .lines()
            .map(str::trim)
            .find(|line| !line.is_empty() && !line.starts_with('#'))?;
        let variant = reqwest::Url::parse(file).ok()?.join(relative).ok()?.to_string();
        playlist = fetch_playlist(client, &variant).await?;
    }
    let mut total = 0.0f64;
    for line in playlist.lines() {
        let line = line.trim();
        if let Some(rest) = line.strip_prefix("#EXTINF:") {
            if let Some(value) = rest.split(',').next().and_then(|v| v.trim().parse::<f64>().ok()) {
                total += value;
            }
        }
    }
    if total > 0.0 {
        Some(total.round() as u64)
    } else {
        None
    }
}

async fn probe_episode(
    client: &reqwest::Client,
    slug: &str,
    episode: u32,
    expected_secs: u64,
) -> Result<Option<Value>, String> {
    let page_url = format!("{GOGO}/{slug}-episode-{episode}");
    let html = get_text(client, &page_url).await?;

    static VIDEO_RE: OnceLock<Regex> = OnceLock::new();
    let video_re = VIDEO_RE.get_or_init(|| Regex::new(r#"data-video="([^"]+)""#).unwrap());

    // Episode pages list one entry per mirror (HD-1, HD-2, ...). Try them all
    // before giving up on the slug.
    let servers: Vec<String> = video_re
        .captures_iter(&html)
        .map(|capture| capture[1].to_string())
        .collect();
    if servers.is_empty() {
        return Ok(None);
    }

    static IFRAME_RE: OnceLock<Regex> = OnceLock::new();
    let iframe_re = IFRAME_RE.get_or_init(|| {
        Regex::new(r#"src="(https?://[^"]*/stream/[a-z0-9\-]+/[0-9]+/[^"]*)""#).unwrap()
    });

    for inner in servers {
        let embed = if inner.contains("/stream/") && inner.contains("megaplay") {
            inner
        } else {
            let player_html = match get_text(client, &inner).await {
                Ok(html) => html,
                Err(_) => continue,
            };
            match iframe_re.captures(&player_html) {
                Some(capture) => capture[1].to_string(),
                None => continue,
            }
        };

        if let Ok(value) = sources_for(client, &embed).await {
            let file = value["file"].as_str().unwrap_or("");
            let floor = if expected_secs >= 600 {
                (expected_secs * 2 / 5).max(150)
            } else if expected_secs > 0 {
                (expected_secs * 2 / 5).max(30)
            } else {
                90
            };
            if let Some(duration) = hls_duration(client, file).await {
                if duration < floor {
                    continue;
                }
            }
            return Ok(Some(value));
        }
    }

    Ok(None)
}

fn finish_stream(mut value: Value, slug: &str, mode: &str, dub_fallback: bool) -> Value {
    if let Value::Object(ref mut map) = value {
        map.insert("mode".to_string(), Value::String(mode.to_lowercase()));
        map.insert("slug".to_string(), Value::String(slug.to_string()));
        if dub_fallback {
            map.insert("dubFallback".to_string(), Value::Bool(true));
        }
    }
    value
}

pub async fn resolve(
    client: &reqwest::Client,
    titles: &[String],
    episode: u32,
    mode: &str,
    expected_secs: u64,
) -> Result<Value, String> {
    let want_dub = mode.eq_ignore_ascii_case("dub");
    let mut page_found = false;

    // Pass 1: guess the source slug from the titles and probe the episode page directly.
    for slug in candidate_slugs(titles, want_dub) {
        match probe_episode(client, &slug, episode, expected_secs).await {
            Ok(Some(value)) => return Ok(finish_stream(value, &slug, mode, false)),
            Ok(None) => page_found = true,
            Err(_) => {}
        }
    }

    // Pass 2: fall back to the site's own search.
    if let Ok(slug) = find_category(client, titles, want_dub).await {
        match probe_episode(client, &slug, episode, expected_secs).await {
            Ok(Some(value)) => return Ok(finish_stream(value, &slug, mode, false)),
            Ok(None) => page_found = true,
            Err(_) => {}
        }
    }

    // Pass 3: dub asked for, nothing there - settle for the sub.
    if want_dub {
        for slug in candidate_slugs(titles, false) {
            if let Ok(Some(value)) = probe_episode(client, &slug, episode, expected_secs).await {
                return Ok(finish_stream(value, &slug, "sub", true));
            }
        }
        if let Ok(slug) = find_category(client, titles, false).await {
            if let Ok(Some(value)) = probe_episode(client, &slug, episode, expected_secs).await {
                return Ok(finish_stream(value, &slug, "sub", true));
            }
        }
    }

    let name = titles.first().cloned().unwrap_or_default();
    if page_found {
        Err(format!(
            "Episode {episode} of {name} isn't on the stream source yet"
        ))
    } else {
        Err(format!("Couldn't find a stream source for \"{name}\""))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // Live network checks — run with `cargo test --lib live_resolves -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn live_resolves_one_piece_episode_1() {
        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(30))
            .build()
            .expect("client");
        let titles = vec!["ONE PIECE".to_string()];
        let value = tauri::async_runtime::block_on(resolve(&client, &titles, 1, "sub", 1440))
            .expect("one piece ep 1 should resolve");
        let file = value["file"].as_str().unwrap_or("");
        assert!(file.starts_with("https://"), "file was {file}");
        assert!(file.contains(".m3u8"), "file was {file}");
        eprintln!("resolved: {value}");
        let tracks = value["tracks"].as_array().cloned().unwrap_or_default();
        assert!(!tracks.is_empty(), "sidecar subtitle track missing: {value}");
        let sub_url = tracks[0]["url"].as_str().unwrap_or("");
        assert!(sub_url.starts_with("https://"), "subtitle url {sub_url}");
        tauri::async_runtime::block_on(async {
            let with_ref = client
                .get(sub_url)
                .header("Referer", PLAYER_REFERER)
                .send()
                .await
                .expect("subtitle request");
            let without_ref = client.get(sub_url).send().await.expect("plain subtitle request");
            eprintln!(
                "subtitle with referer: {}, without: {}",
                with_ref.status(),
                without_ref.status()
            );
            assert!(with_ref.status().is_success(), "subtitle needs player referer");
        });
    }

    #[test]
    #[ignore]
    fn live_resolves_one_piece_samples() {
        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(30))
            .build()
            .expect("client");
        let titles = vec!["ONE PIECE".to_string()];
        for episode in [2u32, 100, 543, 1075, 1100] {
            match tauri::async_runtime::block_on(resolve(&client, &titles, episode, "SUB", 1440)) {
                Ok(value) => {
                    let file = value["file"].as_str().unwrap_or("");
                    assert!(file.starts_with("https://") && file.contains(".m3u8"), "ep {episode}: {file}");
                    eprintln!("ep {episode} -> {} tracks={}", file, value["tracks"].as_array().map(|a| a.len()).unwrap_or(0));
                }
                Err(error) => panic!("ep {episode} failed: {error}"),
            }
        }
    }

    #[test]
    #[ignore]
    fn live_rejects_removed_preview() {
        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(30))
            .build()
            .expect("client");
        let titles = vec!["Death Note".to_string()];
        let result = tauri::async_runtime::block_on(resolve(&client, &titles, 1, "sub", 1380));
        let error = result.expect_err("83s preview must not count as episode 1");
        eprintln!("rejected: {error}");
        assert!(error.contains("stream source"), "unexpected error: {error}");
    }

    #[test]
    #[ignore]
    fn live_resolves_season_and_movie() {
        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(30))
            .build()
            .expect("client");
        for (title, episode) in [
            ("Attack on Titan Season 2", 1u32),
            ("Jujutsu Kaisen 0", 1),
            ("Your Name", 1),
        ] {
            let titles = vec![title.to_string()];
            match tauri::async_runtime::block_on(resolve(&client, &titles, episode, "sub", 1440)) {
                Ok(value) => eprintln!("{title} -> {}", value["file"].as_str().unwrap_or("")),
                Err(error) => panic!("{title} failed: {error}"),
            }
        }
    }
}
