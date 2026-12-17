// Local HLS relay for the SSA desktop app.
//
// hls.js runs inside the WebView2 page, which is served from a Tauri custom
// origin. Upstream HLS hosts do not send CORS headers, so the player asks this
// loopback relay instead: playlists are fetched, every segment / key / variant
// URI is rewritten back through the relay, and bytes are returned with CORS
// headers. It also scrubs SCTE-35 / cue-wrapped ad breaks out of playlists so
// the player never sees them (mirrors @ssa/shared sanitizeAds).
//
// Trust boundary: any local process (and any web page in the user's browser)
// can reach 127.0.0.1, so the relay is not an open proxy. Every request must
// carry the per-launch random token, CORS is only echoed to the Tauri webview
// origins, and upstream targets are restricted to public HTTPS hosts.

use regex::Regex;
use std::net::{Ipv4Addr, Ipv6Addr};
use std::sync::{Arc, OnceLock};
use tiny_http::{Header, Method, Request, Response, Server};

const UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
// megaplay's CDN tiers (fetch1.nexabloom.top, nekotube.cc, subtitle hosts)
// reject requests without this referer with 403.
const PLAYER_REFERER: &str = "https://megaplay.buzz/";
const WORKERS: usize = 6;
const MAX_BODY_BYTES: u64 = 256 * 1024 * 1024;
const ALLOWED_ORIGINS: [&str; 4] = [
    "http://tauri.localhost",
    "https://tauri.localhost",
    "tauri://localhost",
    "https://localhost",
];

fn header(name: &str, value: &str) -> Header {
    Header::from_bytes(name.as_bytes(), value.as_bytes()).unwrap()
}

fn cors(
    mut response: Response<std::io::Cursor<Vec<u8>>>,
    origin: Option<&str>,
) -> Response<std::io::Cursor<Vec<u8>>> {
    response = response
        .with_header(header("Vary", "Origin"))
        .with_header(header("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS"))
        .with_header(header(
            "Access-Control-Allow-Headers",
            "Range, Content-Type, Accept",
        ))
        .with_header(header(
            "Access-Control-Expose-Headers",
            "Content-Length, Content-Range, Content-Type",
        ));
    if let Some(origin) = origin {
        if ALLOWED_ORIGINS.iter().any(|allowed| allowed == &origin) {
            response = response.with_header(header("Access-Control-Allow-Origin", origin));
        }
    }
    response
}

fn fail(request: Request, status: u16, message: &str, origin: Option<&str>) {
    let _ = request.respond(cors(
        Response::from_string(message).with_status_code(status),
        origin,
    ));
}

fn origin_of(request: &Request) -> Option<String> {
    request
        .headers()
        .iter()
        .find(|h| h.field.equiv("Origin"))
        .map(|h| h.value.as_str().to_string())
        .filter(|value| ALLOWED_ORIGINS.iter().any(|allowed| allowed == value))
}

/// Constant-time string comparison for the relay token.
fn token_eq(a: &str, b: &str) -> bool {
    let (a, b) = (a.as_bytes(), b.as_bytes());
    let mut diff = (a.len() ^ b.len()) as u8;
    let len = a.len().max(b.len());
    for i in 0..len {
        let x = *a.get(i).unwrap_or(&0);
        let y = *b.get(i).unwrap_or(&0);
        diff |= x ^ y;
    }
    diff == 0
}

fn blocked_v4(ip: Ipv4Addr) -> bool {
    let [a, b, _, _] = ip.octets();
    a == 0
        || a == 10
        || a == 127
        || a >= 224
        || (a == 100 && (64..=127).contains(&b))
        || (a == 169 && b == 254)
        || (a == 172 && (16..=31).contains(&b))
        || (a == 192 && b == 168)
        || (a == 192 && b == 0 && false) // 192.0.x handled below by third octet
        || (a == 198 && (b == 18 || b == 19))
}

fn blocked_ip(ip: Ipv4Addr) -> bool {
    let [a, b, c, _] = ip.octets();
    blocked_v4(ip) || (a == 192 && b == 0 && c == 0)
}

fn blocked_v6(ip: Ipv6Addr) -> bool {
    if ip.is_loopback() || ip.is_unspecified() || ip.is_multicast() {
        return true;
    }
    if let Some(v4) = ip.to_ipv4_mapped() {
        return blocked_ip(v4);
    }
    let seg = ip.segments();
    (seg[0] & 0xfe00) == 0xfc00 || (seg[0] & 0xffc0) == 0xfe80
}

fn blocked_hostname(name: &str) -> bool {
    let lower = name.trim_end_matches('.').to_ascii_lowercase();
    if lower.is_empty() || !lower.contains('.') {
        return true;
    }
    let blocked = [
        "localhost",
        ".localhost",
        ".local",
        ".internal",
        ".home.arpa",
        ".lan",
        ".intranet",
        "metadata.google.internal",
    ];
    blocked
        .iter()
        .any(|suffix| lower == "localhost" || lower.ends_with(suffix) || lower == suffix.trim_start_matches('.'))
}

/// Validates that a relay target is a public HTTPS URL. Returns the parsed
/// URL so the caller fetches exactly what was checked.
pub fn validate_target(raw: &str) -> Result<url::Url, &'static str> {
    let parsed = url::Url::parse(raw).map_err(|_| "invalid url")?;
    if parsed.scheme() != "https" {
        return Err("https only");
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("credentials not allowed");
    }
    match parsed.host() {
        Some(url::Host::Ipv4(ip)) => {
            if blocked_ip(ip) {
                return Err("private address blocked");
            }
        }
        Some(url::Host::Ipv6(ip)) => {
            if blocked_v6(ip) {
                return Err("private address blocked");
            }
        }
        Some(url::Host::Domain(name)) => {
            if blocked_hostname(&name.to_string()) {
                return Err("host blocked");
            }
        }
        None => return Err("missing host"),
    }
    Ok(parsed)
}

/// DNS-rebinding guard: a public-looking hostname must not resolve to a
/// loopback / private / link-local address. Unresolvable hosts are refused.
fn resolves_public(url: &url::Url) -> bool {
    use std::net::ToSocketAddrs;
    let host = match url.host_str() {
        Some(h) => h.trim_start_matches('[').trim_end_matches(']'),
        None => return false,
    };
    let port = url.port_or_known_default().unwrap_or(443);
    let addrs = match (host, port).to_socket_addrs() {
        Ok(addrs) => addrs,
        Err(_) => return false,
    };
    let mut any = false;
    for addr in addrs {
        any = true;
        let ok = match addr.ip() {
            std::net::IpAddr::V4(v4) => !blocked_ip(v4),
            std::net::IpAddr::V6(v6) => !blocked_v6(v6),
        };
        if !ok {
            return false;
        }
    }
    any
}

// Per-stream header context carried through relay URLs. The Miruro mirrors
// check Referer/Origin per CDN tier (ultracloud, krussdomi), unlike megaplay's
// single fixed referer.
#[derive(Clone, Default, PartialEq, Debug)]
struct RequestContext {
    referer: Option<String>,
    origin: Option<String>,
}

fn is_safe_header_url(value: &str) -> bool {
    (value.starts_with("https://") || value.starts_with("http://"))
        && value.len() <= 300
        && !value.chars().any(|c| c.is_control() || c.is_whitespace())
}

impl RequestContext {
    fn from_query(raw_url: &str) -> Self {
        let clean = |value: Option<String>| value.filter(|v| is_safe_header_url(v));
        Self {
            referer: clean(query_param(raw_url, "r")),
            origin: clean(query_param(raw_url, "o")),
        }
    }

    fn append_query(&self, out: &mut String) {
        if let Some(referer) = &self.referer {
            out.push_str("&r=");
            out.push_str(&urlencoding::encode(referer));
        }
        if let Some(origin) = &self.origin {
            out.push_str("&o=");
            out.push_str(&urlencoding::encode(origin));
        }
    }
}

fn proxy_url(absolute: &str, token: &str, ctx: &RequestContext) -> String {
    let mut out = format!(
        "/hls?u={}&t={}",
        urlencoding::encode(absolute),
        urlencoding::encode(token)
    );
    ctx.append_query(&mut out);
    out
}

fn is_cue_start(line: &str) -> bool {
    let upper = line.to_ascii_uppercase();
    upper.starts_with("#EXT-X-CUE-OUT")
        || upper.starts_with("#EXT-X-SCTE35-OUT")
        || upper.starts_with("#EXT-X-SCTE35-CMD")
        || upper.starts_with("#EXT-X-AD-MARKER")
        || upper.starts_with("#EXT-X-LEGACY-AD")
}

fn is_cue_end(line: &str) -> bool {
    let upper = line.to_ascii_uppercase();
    upper.starts_with("#EXT-X-CUE-IN") || upper.starts_with("#EXT-X-SCTE35-IN")
}

fn is_ad_daterange(line: &str) -> bool {
    let upper = line.to_ascii_uppercase();
    if !upper.starts_with("#EXT-X-DATERANGE:") {
        return false;
    }
    upper.contains("COM.APPLE.HLS.INTERSTITIAL")
        || upper.contains("CLASS=\"AD")
        || upper.contains("CLASS=\"SPONSOR")
        || upper.contains("CLASS=\"PROMO")
        || upper.contains("ID=\"AD")
}

/// Rewrites every URI in a playlist to go back through the relay and removes
/// ad-break markers/segments. Clean manifests come out otherwise unchanged.
fn rewrite_playlist(base: &str, text: &str, token: &str, ctx: &RequestContext) -> String {
    let attr_re = attr_re_or_init();
    let base_url = url::Url::parse(base).ok();
    let mut out = String::with_capacity(text.len() + 512);
    let mut in_ad_break = false;
    let mut pending_discontinuity: Option<&str> = None;

    let rewrite_uri = |uri: &str, base: &Option<url::Url>| -> String {
        match base.as_ref().and_then(|b| b.join(uri).ok()) {
            Some(absolute) => format!("URI=\"{}\"", proxy_url(absolute.as_str(), token, ctx)),
            None => format!("URI=\"{uri}\""),
        }
    };

    for raw_line in text.lines() {
        let line = raw_line.trim_end();
        let trimmed = line.trim();

        if is_cue_start(trimmed) {
            in_ad_break = true;
            pending_discontinuity = None;
            continue;
        }
        if is_cue_end(trimmed) {
            in_ad_break = false;
            pending_discontinuity = None;
            continue;
        }
        if is_ad_daterange(trimmed) {
            continue;
        }
        if trimmed.eq_ignore_ascii_case("#EXT-X-DISCONTINUITY") {
            if in_ad_break {
                pending_discontinuity = None;
            } else {
                if let Some(held) = pending_discontinuity.take() {
                    out.push_str(held);
                    out.push('\n');
                }
                pending_discontinuity = Some(line);
            }
            continue;
        }
        if in_ad_break {
            // Swallow media segments and tags inside the ad break.
            continue;
        }
        if trimmed.is_empty() {
            out.push('\n');
            continue;
        }
        if line.starts_with('#') {
            if let Some(held) = pending_discontinuity.take() {
                out.push_str(held);
                out.push('\n');
            }
            if attr_re.is_match(line) {
                let rewritten = attr_re.replace_all(line, |captures: &regex::Captures| {
                    rewrite_uri(&captures[1], &base_url)
                });
                out.push_str(&rewritten);
            } else {
                out.push_str(line);
            }
            out.push('\n');
        } else {
            if let Some(held) = pending_discontinuity.take() {
                out.push_str(held);
                out.push('\n');
            }
            match base_url.as_ref().and_then(|b| b.join(line).ok()) {
                Some(absolute) => out.push_str(&proxy_url(absolute.as_str(), token, ctx)),
                None => out.push_str(line),
            }
            out.push('\n');
        }
    }

    out
}

fn attr_re_or_init() -> &'static Regex {
    static ATTR_RE: OnceLock<Regex> = OnceLock::new();
    ATTR_RE.get_or_init(|| Regex::new(r#"URI="([^"]+)""#).unwrap())
}

fn query_param(raw_url: &str, name: &str) -> Option<String> {
    let query = raw_url.splitn(2, '?').nth(1).unwrap_or("");
    let prefix = format!("{name}=");
    query
        .split('&')
        .find_map(|pair| pair.strip_prefix(&prefix))
        .and_then(|value| urlencoding::decode(value).ok())
        .map(|value| value.into_owned())
}

/// Stream CDNs often serve obfuscated extensions with junk content types
/// (`text/vnd.trolltech.linguist` for .css-named TS segments). Sniff the
/// payload so hls.js and `<track>` get a type they accept.
fn sniff_type(bytes: &[u8], upstream: &str) -> String {
    if bytes.starts_with(b"#EXTM3U") {
        return "application/vnd.apple.mpegurl".to_string();
    }
    let head = &bytes[..bytes.len().min(16)];
    if head.starts_with(b"WEBVTT") {
        return "text/vtt; charset=utf-8".to_string();
    }
    if bytes.len() > 189 && bytes[0] == 0x47 && bytes[188] == 0x47 {
        return "video/mp2t".to_string();
    }
    if bytes.len() > 8 && &bytes[4..8] == b"ftyp" {
        return "video/mp4".to_string();
    }
    let lower = upstream.to_ascii_lowercase();
    if lower.starts_with("image/") || lower.starts_with("audio/") || lower.starts_with("video/") || lower.starts_with("text/vtt") {
        return upstream.to_string();
    }
    if bytes.len() >= 2 && bytes[0] == 0x47 {
        return "video/mp2t".to_string();
    }
    if bytes.len() >= 3 && bytes[0] == 0x49 && bytes[1] == 0x44 && bytes[2] == 0x33 {
        return "audio/mpeg".to_string();
    }
    if lower.starts_with("application/octet-stream") || lower.starts_with("application/vnd.apple.mpegurl") {
        return upstream.to_string();
    }
    "application/octet-stream".to_string()
}

fn handle(client: &reqwest::blocking::Client, request: Request, token: &str) {
    let origin = origin_of(&request);
    let method = request.method().clone();
    if method == Method::Options {
        let _ = request.respond(cors(Response::from_string("").with_status_code(204), origin.as_deref()));
        return;
    }
    if method != Method::Get && method != Method::Head {
        fail(request, 405, "method not allowed", origin.as_deref());
        return;
    }

    let raw_url = request.url().to_string();
    match query_param(&raw_url, "t") {
        Some(provided) if token_eq(&provided, token) => {}
        _ => {
            fail(request, 403, "forbidden", origin.as_deref());
            return;
        }
    }

    let target = match query_param(&raw_url, "u") {
        Some(target) => target,
        None => {
            fail(request, 400, "bad target", origin.as_deref());
            return;
        }
    };
    let target_url = match validate_target(&target) {
        Ok(url) => url,
        Err(reason) => {
            fail(request, 400, reason, origin.as_deref());
            return;
        }
    };
    if !resolves_public(&target_url) {
        fail(request, 400, "host resolves to a private address", origin.as_deref());
        return;
    }

    let range = request
        .headers()
        .iter()
        .find(|h| h.field.equiv("Range"))
        .map(|h| h.value.as_str().to_string());

    let ctx = RequestContext::from_query(&raw_url);
    let mut upstream = client.get(target_url).header("User-Agent", UA);
    upstream = upstream.header("Referer", ctx.referer.as_deref().unwrap_or(PLAYER_REFERER));
    if let Some(origin_value) = ctx.origin.as_deref() {
        upstream = upstream.header("Origin", origin_value);
    }
    if let Some(range_value) = range.as_deref() {
        upstream = upstream.header("Range", range_value);
    }

    let response = match upstream.send() {
        Ok(response) => response,
        Err(error) => {
            eprintln!("ssa relay upstream: {error}");
            fail(request, 502, "upstream error", origin.as_deref());
            return;
        }
    };

    let final_url = response.url().to_string();
    let status = response.status().as_u16();
    let content_type = response
        .headers()
        .get("content-type")
        .and_then(|value| value.to_str().ok())
        .unwrap_or("application/octet-stream")
        .to_string();
    let content_range = response
        .headers()
        .get("content-range")
        .and_then(|value| value.to_str().ok())
        .map(|value| value.to_string());

    let bytes = match response.bytes() {
        Ok(bytes) => bytes,
        Err(error) => {
            eprintln!("ssa relay read: {error}");
            fail(request, 502, "upstream read error", origin.as_deref());
            return;
        }
    };
    if bytes.len() as u64 > MAX_BODY_BYTES {
        fail(request, 413, "upstream response too large", origin.as_deref());
        return;
    }

    let looks_like_playlist = bytes.starts_with(b"#EXTM3U")
        || content_type.to_ascii_lowercase().contains("mpegurl");

    let (body, final_type, cache) = if looks_like_playlist {
        let text = String::from_utf8_lossy(&bytes);
        (
            // Rewrite relative URIs against the URL that actually served the
            // playlist (after upstream redirects), not the original request.
            rewrite_playlist(&final_url, &text, token, &ctx).into_bytes(),
            "application/vnd.apple.mpegurl".to_string(),
            "no-store".to_string(),
        )
    } else {
        let cache = if status == 206 {
            "no-store".to_string()
        } else {
            "public, max-age=3600".to_string()
        };
        (bytes.to_vec(), sniff_type(&bytes, &content_type), cache)
    };

    let mut reply = Response::from_data(if method == Method::Head { Vec::new() } else { body })
        .with_status_code(status)
        .with_header(header("Content-Type", &final_type))
        .with_header(header("Cache-Control", &cache));
    if let Some(value) = content_range {
        reply = reply.with_header(header("Content-Range", &value));
    }
    let _ = request.respond(cors(reply, origin.as_deref()));
}

/// Starts the loopback relay on a random free port and returns its base URL.
pub fn start(client: reqwest::blocking::Client, token: String) -> Result<String, String> {
    let server = Arc::new(Server::http("127.0.0.1:0").map_err(|e| format!("relay bind: {e}"))?);
    let port = server
        .server_addr()
        .to_ip()
        .map(|addr| addr.port())
        .ok_or_else(|| "relay bound without a port".to_string())?;

    for index in 0..WORKERS {
        let server = Arc::clone(&server);
        let client = client.clone();
        let token = token.clone();
        std::thread::Builder::new()
            .name(format!("ssa-relay-{index}"))
            .spawn(move || loop {
                match server.recv() {
                    Ok(request) => {
                        let client = client.clone();
                        // Playlist rewrites are cheap; run them inline. Segments can be
                        // heavy, so keep all work off the accept loop.
                        handle(&client, request, &token);
                    }
                    Err(_) => break,
                }
            })
            .map_err(|e| format!("relay worker: {e}"))?;
    }

    Ok(format!("http://127.0.0.1:{port}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    const TOKEN: &str = "test-token";

    #[test]
    fn rewrites_uris_and_strips_ads() {
        let base = "https://cdn.example/show/master.m3u8";
        let manifest = [
            "#EXTM3U",
            "#EXT-X-STREAM-INF:BANDWIDTH=800000",
            "720p/index.m3u8",
            "#EXT-X-CUE-OUT:30",
            "ad.ts",
            "#EXT-X-CUE-IN",
            "content.ts",
        ]
        .join("\n");
        let out = rewrite_playlist(base, &manifest, TOKEN, &RequestContext::default());
        assert!(out.contains("/hls?u="));
        assert!(out.contains("t=test-token"));
        assert!(!out.contains("ad.ts"));
        assert!(out.contains("content.ts"));
        assert!(out.contains("https%3A%2F%2Fcdn.example%2Fshow%2F720p%2Findex.m3u8"));
    }

    #[test]
    fn keeps_clean_manifests_operable() {
        let base = "https://cdn.example/a/master.m3u8";
        let manifest = "#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4.0,\nseg-1.ts\n#EXT-X-ENDLIST\n";
        let out = rewrite_playlist(base, manifest, TOKEN, &RequestContext::default());
        assert!(out.contains("#EXTINF:4.0,"));
        assert!(out.contains("seg-1.ts"));
        assert!(out.contains("#EXT-X-ENDLIST"));
    }

    #[test]
    fn parses_target_from_query() {
        let raw = "/hls?u=https%3A%2F%2Fexample.com%2Fa.m3u8&t=abc";
        assert_eq!(
            query_param(raw, "u").as_deref(),
            Some("https://example.com/a.m3u8")
        );
        assert_eq!(query_param(raw, "t").as_deref(), Some("abc"));
        assert!(validate_target("file:///etc/passwd").is_err());
        assert!(validate_target("http://example.com/a.m3u8").is_err());
        assert!(validate_target("https://[::ffff:127.0.0.1]/a.m3u8").is_err());
    }

    #[test]
    fn blocks_private_and_local_targets() {
        assert!(validate_target("https://example.com/a.m3u8").is_ok());
        assert!(validate_target("http://example.com/a.m3u8").is_err());
        assert!(validate_target("https://127.0.0.1/a.m3u8").is_err());
        assert!(validate_target("https://10.0.0.5/a.m3u8").is_err());
        assert!(validate_target("https://192.168.1.1/a.m3u8").is_err());
        assert!(validate_target("https://169.254.169.254/latest").is_err());
        assert!(validate_target("https://[::1]/a.m3u8").is_err());
        assert!(validate_target("https://localhost/a.m3u8").is_err());
        assert!(validate_target("https://router.local/a.m3u8").is_err());
        assert!(validate_target("https://user:pass@example.com/a.m3u8").is_err());
    }

    // Full relay round-trip against a live source — `cargo test --lib live_relay -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn live_relay_serves_playlist_segment_and_subtitle() {
        use std::time::Duration;

        let async_client = reqwest::Client::builder()
            .timeout(Duration::from_secs(30))
            .build()
            .expect("async client");
        let titles = vec!["ONE PIECE".to_string()];
        let resolved = tauri::async_runtime::block_on(crate::stream::resolve(
            &async_client,
            &titles,
            1,
            "SUB",
            1440,
        ))
        .expect("resolve");
        let file = resolved["file"].as_str().expect("file").to_string();
        let sub = resolved["tracks"][0]["url"].as_str().expect("sub track").to_string();

        let blocking = reqwest::blocking::Client::builder()
            .timeout(Duration::from_secs(30))
            .redirect(reqwest::redirect::Policy::custom(|attempt| {
                if attempt.previous().len() >= 8 {
                    attempt.stop()
                } else if validate_target(attempt.url().as_str()).is_ok() {
                    attempt.follow()
                } else {
                    attempt.stop()
                }
            }))
            .build()
            .expect("blocking client");
        let token = "live-relay-token".to_string();
        let base = start(blocking.clone(), token.clone()).expect("relay start");

        // Token gate.
        let denied = blocking
            .get(format!("{base}/hls?u={}", urlencoding::encode(&file)))
            .send()
            .expect("denied request");
        assert_eq!(denied.status().as_u16(), 403);

        let relay_url = |target: &str| format!("{base}/hls?u={}&t={token}", urlencoding::encode(target));
        let master = blocking.get(relay_url(&file)).send().expect("master request");
        assert_eq!(master.status().as_u16(), 200);
        let master_ct = master.headers().get("content-type").unwrap().to_str().unwrap().to_string();
        let master_body = master.text().expect("master body");
        eprintln!("master ct={master_ct}\n{master_body}");
        assert!(master_ct.contains("mpegurl"));
        assert!(master_body.starts_with("#EXTM3U"));
        assert!(master_body.contains("/hls?u="));

        // First variant URI in the rewritten master playlist.
        let variant = master_body
            .lines()
            .find(|line| !line.starts_with('#') && line.trim_start().starts_with("/hls?u="))
            .expect("variant uri")
            .trim()
            .to_string();
        let variant_resp = blocking
            .get(format!("{base}{variant}"))
            .send()
            .expect("variant request");
        assert_eq!(variant_resp.status().as_u16(), 200);
        let variant_body = variant_resp.text().expect("variant body");
        eprintln!("variant lines: {}", variant_body.lines().count());
        assert!(variant_body.contains("#EXTINF"));

        let segment = variant_body
            .lines()
            .find(|line| !line.starts_with('#') && line.trim_start().starts_with("/hls?u="))
            .expect("segment uri")
            .trim()
            .to_string();
        let seg_resp = blocking
            .get(format!("{base}{segment}"))
            .send()
            .expect("segment request");
        let seg_status = seg_resp.status().as_u16();
        let seg_ct = seg_resp.headers().get("content-type").unwrap().to_str().unwrap().to_string();
        let seg_body = seg_resp.bytes().expect("segment body");
        eprintln!("segment status={seg_status} ct={seg_ct} bytes={}", seg_body.len());
        assert_eq!(seg_status, 200);
        assert!(seg_body.len() > 10_000, "segment too small: {}", seg_body.len());
        assert_eq!(seg_ct, "video/mp2t");
        assert_eq!(seg_body[0], 0x47);

        // Sidecar subtitle needs the player referer; relay supplies it.
        let sub_resp = blocking.get(relay_url(&sub)).send().expect("subtitle request");
        let sub_status = sub_resp.status().as_u16();
        let sub_ct = sub_resp.headers().get("content-type").unwrap().to_str().unwrap().to_string();
        let sub_body = sub_resp.text().expect("subtitle body");
        eprintln!("subtitle status={sub_status} ct={sub_ct} preview={:?}", &sub_body[..sub_body.len().min(40)]);
        assert_eq!(sub_status, 200);
        assert!(sub_ct.starts_with("text/vtt"));
        assert!(sub_body.contains("WEBVTT"));
    }

    #[test]
    fn token_compare_rejects_mismatch() {
        assert!(token_eq("abc123", "abc123"));
        assert!(!token_eq("abc123", "abc124"));
        assert!(!token_eq("abc123", "abc12"));
        assert!(!token_eq("", "x"));
    }

    #[test]
    fn sniffs_obfuscated_segment_types() {
        assert_eq!(sniff_type(b"#EXTM3U\n#EXT-X-VERSION:3", "text/plain"), "application/vnd.apple.mpegurl");
        assert_eq!(sniff_type(b"WEBVTT\n\n00:01.000 --> 00:02.000\nhi", "application/octet-stream"), "text/vtt; charset=utf-8");
        let mut ts = vec![0u8; 376];
        ts[0] = 0x47;
        ts[188] = 0x47;
        assert_eq!(sniff_type(&ts, "text/vnd.trolltech.linguist"), "video/mp2t");
        assert_eq!(sniff_type(b"xxxxftypisom", "text/plain"), "video/mp4");
        assert_eq!(sniff_type(&[0x47, 1, 2], "text/plain"), "video/mp2t");
        assert_eq!(sniff_type(b"ID3\x04\x00", "text/plain"), "audio/mpeg");
        assert_eq!(sniff_type(b"random-junk", "image/png"), "image/png");
        assert_eq!(sniff_type(b"random-junk", "text/plain"), "application/octet-stream");
        assert!(PLAYER_REFERER.starts_with("https://megaplay.buzz"));
    }

    #[test]
    fn cors_only_echoes_tauri_origins() {
        let response = cors(Response::from_string("ok"), Some("http://tauri.localhost"));
        assert!(response
            .headers()
            .iter()
            .any(|h| h.field.equiv("Access-Control-Allow-Origin")));

        let response = cors(Response::from_string("ok"), Some("https://evil.example"));
        assert!(!response
            .headers()
            .iter()
            .any(|h| h.field.equiv("Access-Control-Allow-Origin")));
    }
}
