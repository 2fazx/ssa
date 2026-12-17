// AniList bridge: home shelves, full-catalog search/browse, series detail,
// airing schedule and stream resolution. Every command is cached in memory so
// the UI can dart between pages without hammering the public API.

use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::State;

const ENDPOINT: &str = "https://graphql.anilist.co";

const CARD_FRAGMENT: &str = r#"
fragment card on Media {
  id
  idMal
  title { english romaji native }
  coverImage { extraLarge color }
  bannerImage
  description(asHtml: false)
  format
  status
  episodes
  duration
  averageScore
  popularity
  season
  seasonYear
  genres
  nextAiringEpisode { episode airingAt }
}
"#;

pub struct AppState {
    client: reqwest::Client,
    cache: Mutex<HashMap<String, (Instant, Value)>>,
    pub proxy_base: String,
    pub proxy_token: String,
}

impl AppState {
    pub fn new(proxy_base: String, proxy_token: String) -> Self {
        let client = reqwest::Client::builder()
            .user_agent("SSA/1.0 (Windows desktop)")
            .timeout(Duration::from_secs(25))
            .connect_timeout(Duration::from_secs(10))
            .build()
            .expect("http client");
        Self {
            client,
            cache: Mutex::new(HashMap::new()),
            proxy_base,
            proxy_token,
        }
    }

    pub fn client(&self) -> &reqwest::Client {
        &self.client
    }

    fn cached(&self, key: &str, ttl: Duration) -> Option<Value> {
        let guard = self.cache.lock().ok()?;
        let (at, value) = guard.get(key)?;
        if at.elapsed() < ttl {
            Some(value.clone())
        } else {
            None
        }
    }

    fn store(&self, key: &str, value: &Value) {
        if let Ok(mut guard) = self.cache.lock() {
            guard.insert(key.to_string(), (Instant::now(), value.clone()));
            if guard.len() > 512 {
                guard.clear();
            }
        }
    }
}

async fn gql(state: &AppState, query: &str, variables: Value) -> Result<Value, String> {
    let response = state
        .client
        .post(ENDPOINT)
        .json(&json!({ "query": query, "variables": variables }))
        .send()
        .await
        .map_err(|e| format!("network: {e}"))?;

    let status = response.status();
    let body = response
        .text()
        .await
        .map_err(|e| format!("body: {e}"))?;

    if !status.is_success() {
        return Err(format!("anilist {status}: {}", truncate(&body, 240)));
    }

    let value: Value = serde_json::from_str(&body).map_err(|e| format!("json: {e}"))?;

    if let Some(errors) = value.get("errors") {
        return Err(format!("anilist: {}", truncate(&errors.to_string(), 240)));
    }

    value
        .get("data")
        .cloned()
        .ok_or_else(|| "anilist: empty response".to_string())
}

fn truncate(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        s.to_string()
    } else {
        s.chars().take(max).collect::<String>() + "..."
    }
}

fn clean_html(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut in_tag = false;
    for ch in input.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => in_tag = false,
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    let decoded = out
        .replace("&quot;", "\"")
        .replace("&#039;", "'")
        .replace("&apos;", "'")
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&mdash;", "—")
        .replace("&ndash;", "–")
        .replace("&nbsp;", " ");

    static CREDIT_RE: OnceLock<regex::Regex> = OnceLock::new();
    let credit_re = CREDIT_RE
        .get_or_init(|| regex::Regex::new(r"(?i)\s*\(source:[^)]*\)\s*$").unwrap());
    credit_re.replace(decoded.trim_end(), "").trim_end().to_string()
}

fn display_title(media: &Value) -> String {
    for key in ["english", "romaji", "native"] {
        if let Some(title) = media["title"][key].as_str() {
            if !title.trim().is_empty() {
                return title.to_string();
            }
        }
    }
    "Untitled".to_string()
}

fn episodes_of(media: &Value) -> i64 {
    if let Some(episodes) = media["episodes"].as_i64() {
        return episodes.max(1);
    }
    if let Some(next) = media["nextAiringEpisode"]["episode"].as_i64() {
        return (next - 1).max(1);
    }
    // Ongoing shows without an episode count still need a sane rail length.
    match media["status"].as_str() {
        Some("RELEASING") => 12,
        _ => 1,
    }
}

fn card(media: &Value) -> Value {
    json!({
        "id": media["id"].as_i64().unwrap_or(0),
        "idMal": media["idMal"].as_i64(),
        "title": display_title(media),
        "romaji": media["title"]["romaji"].as_str(),
        "native": media["title"]["native"].as_str(),
        "cover": media["coverImage"]["extraLarge"].as_str().unwrap_or(""),
        "color": media["coverImage"]["color"].as_str().unwrap_or("#f47521"),
        "banner": media["bannerImage"].as_str(),
        "description": truncate(&clean_html(media["description"].as_str().unwrap_or("")), 700),
        "format": media["format"].as_str().unwrap_or("TV"),
        "status": media["status"].as_str().unwrap_or("UNKNOWN"),
        "episodes": episodes_of(media),
        "duration": media["duration"].as_i64(),
        "score": media["averageScore"].as_i64(),
        "popularity": media["popularity"].as_i64().unwrap_or(0),
        "season": media["season"].as_str(),
        "year": media["seasonYear"].as_i64(),
        "genres": media["genres"].clone(),
        "nextEpisode": media["nextAiringEpisode"]["episode"].as_i64(),
        "nextAiringAt": media["nextAiringEpisode"]["airingAt"].as_i64(),
    })
}

fn cards(data: &Value, key: &str) -> Value {
    let items: Vec<Value> = data[key]["media"]
        .as_array()
        .map(|list| list.iter().map(card).collect())
        .unwrap_or_default();
    Value::Array(items)
}

async fn home_inner(state: &AppState, season: String, year: i64) -> Result<Value, String> {
    let query = format!(
        r#"
query ($page: Int, $perPage: Int, $season: MediaSeason, $year: Int) {{
  trending: Page(page: $page, perPage: $perPage) {{
    media(type: ANIME, isAdult: false, sort: TRENDING_DESC) {{ ...card }}
  }}
  popular: Page(page: $page, perPage: $perPage) {{
    media(type: ANIME, isAdult: false, sort: POPULARITY_DESC) {{ ...card }}
  }}
  season: Page(page: $page, perPage: $perPage) {{
    media(type: ANIME, isAdult: false, season: $season, seasonYear: $year, sort: POPULARITY_DESC) {{ ...card }}
  }}
  top: Page(page: $page, perPage: $perPage) {{
    media(type: ANIME, isAdult: false, sort: SCORE_DESC) {{ ...card }}
  }}
  upcoming: Page(page: $page, perPage: 12) {{
    media(type: ANIME, isAdult: false, status: NOT_YET_RELEASED, sort: POPULARITY_DESC) {{ ...card }}
  }}
}}
{CARD_FRAGMENT}
"#
    );

    let data = gql(
        state,
        &query,
        json!({ "page": 1, "perPage": 24, "season": season, "year": year }),
    )
    .await?;

    Ok(json!({
        "trending": cards(&data, "trending"),
        "popular": cards(&data, "popular"),
        "season": cards(&data, "season"),
        "top": cards(&data, "top"),
        "upcoming": cards(&data, "upcoming"),
        "seasonLabel": format!("{} {}", title_case(&season), year),
    }))
}

fn title_case(value: &str) -> String {
    let lower = value.to_lowercase();
    let mut chars = lower.chars();
    match chars.next() {
        Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
        None => lower,
    }
}

#[tauri::command]
pub async fn home(
    state: State<'_, AppState>,
    season: String,
    year: i64,
) -> Result<Value, String> {
    let key = format!("home:{season}:{year}");
    if let Some(hit) = state.cached(&key, Duration::from_secs(600)) {
        return Ok(hit);
    }
    let value = home_inner(&state, season, year).await?;
    state.store(&key, &value);
    Ok(value)
}

#[allow(clippy::too_many_arguments)]
async fn search_inner(
    state: &AppState,
    query: Option<String>,
    genre: Option<String>,
    season: Option<String>,
    year: Option<i64>,
    format: Option<String>,
    status: Option<String>,
    sort: Option<String>,
    page: i64,
) -> Result<Value, String> {
    let gql_query = format!(
        r#"
query ($page: Int, $perPage: Int, $search: String, $genre: String, $season: MediaSeason, $year: Int, $format: MediaFormat, $status: MediaStatus, $sort: [MediaSort]) {{
  Page(page: $page, perPage: $perPage) {{
    pageInfo {{ hasNextPage currentPage lastPage }}
    media(type: ANIME, isAdult: false, search: $search, genre: $genre, season: $season, seasonYear: $year, format: $format, status: $status, sort: $sort) {{ ...card }}
  }}
}}
{CARD_FRAGMENT}
"#
    );

    let sort_array = json!([sort.unwrap_or_else(|| "POPULARITY_DESC".to_string())]);

    let mut variables = serde_json::Map::new();
    variables.insert("page".to_string(), json!(page));
    variables.insert("perPage".to_string(), json!(50));
    variables.insert("sort".to_string(), sort_array);

    if let Some(value) = query.filter(|value| !value.trim().is_empty()) {
        variables.insert("search".to_string(), json!(value.trim()));
    }
    if let Some(value) = genre.filter(|value| !value.trim().is_empty()) {
        variables.insert("genre".to_string(), json!(value));
    }
    if let Some(value) = season.filter(|value| !value.trim().is_empty()) {
        variables.insert("season".to_string(), json!(value));
    }
    if let Some(value) = year {
        variables.insert("year".to_string(), json!(value));
    }
    if let Some(value) = format.filter(|value| !value.trim().is_empty()) {
        variables.insert("format".to_string(), json!(value));
    }
    if let Some(value) = status.filter(|value| !value.trim().is_empty()) {
        variables.insert("status".to_string(), json!(value));
    }

    let data = gql(state, &gql_query, Value::Object(variables)).await?;

    Ok(json!({
        "items": cards(&data, "Page"),
        "hasNext": data["Page"]["pageInfo"]["hasNextPage"].as_bool().unwrap_or(false),
        "page": page,
    }))
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn search(
    state: State<'_, AppState>,
    query: Option<String>,
    genre: Option<String>,
    season: Option<String>,
    year: Option<i64>,
    format: Option<String>,
    status: Option<String>,
    sort: Option<String>,
    page: Option<i64>,
) -> Result<Value, String> {
    let page = page.unwrap_or(1).max(1);
    let key = format!(
        "search:{:?}:{:?}:{:?}:{:?}:{:?}:{:?}:{:?}:{page}",
        query, genre, season, year, format, status, sort
    );
    if let Some(hit) = state.cached(&key, Duration::from_secs(300)) {
        return Ok(hit);
    }
    let value = search_inner(
        &state, query, genre, season, year, format, status, sort, page,
    )
    .await?;
    state.store(&key, &value);
    Ok(value)
}

fn parse_episode_label(raw: &str) -> Option<(u32, String)> {
    let trimmed = raw.trim();
    let rest = trimmed
        .strip_prefix("Episode ")
        .or_else(|| trimmed.strip_prefix("Episode"))
        .unwrap_or("")
        .trim_start();
    let digits_end = rest.find(|ch: char| !ch.is_ascii_digit()).unwrap_or(rest.len());
    if digits_end == 0 {
        return None;
    }
    let number: u32 = rest[..digits_end].parse().ok()?;
    let tail = rest[digits_end..].trim();
    let title = tail
        .strip_prefix('-')
        .or_else(|| tail.strip_prefix('\u{2013}'))
        .or_else(|| tail.strip_prefix('\u{2014}'))
        .unwrap_or(tail)
        .trim()
        .to_string();
    Some((number, title))
}

// AniList streaming episodes arrive newest-first for long shows; index by parsed number.
fn streaming_episodes(media: &Value) -> Vec<Value> {
    let mut rows: Vec<(u32, Value)> = media["streamingEpisodes"]
        .as_array()
        .map(|list| {
            list.iter()
                .filter_map(|entry| {
                    let raw = entry["title"].as_str()?;
                    let (number, title) = parse_episode_label(raw)?;
                    Some((
                        number,
                        json!({
                            "number": number,
                            "title": title,
                            "thumbnail": entry["thumbnail"].as_str().unwrap_or(""),
                        }),
                    ))
                })
                .collect()
        })
        .unwrap_or_default();
    rows.sort_by_key(|(number, _)| *number);
    rows.dedup_by_key(|(number, _)| *number);
    rows.into_iter().map(|(_, value)| value).collect()
}

fn recommendations(media: &Value) -> Vec<Value> {
    media["recommendations"]["nodes"]
        .as_array()
        .map(|list| {
            list.iter()
                .filter_map(|node| {
                    let rec = &node["mediaRecommendation"];
                    if rec.is_null() || rec["id"].as_i64().is_none() {
                        None
                    } else {
                        Some(card(rec))
                    }
                })
                .collect()
        })
        .unwrap_or_default()
}

async fn detail_inner(state: &AppState, id: i64) -> Result<Value, String> {
    let query = format!(
        r#"
query ($id: Int) {{
  Media(id: $id, type: ANIME) {{
    id
    idMal
    title {{ english romaji native }}
    bannerImage
    coverImage {{ extraLarge color }}
    description(asHtml: false)
    genres
    averageScore
    popularity
    season
    seasonYear
    format
    status
    episodes
    duration
    nextAiringEpisode {{ episode airingAt }}
    synonyms
    studios(isMain: true) {{ edges {{ node {{ name }} }} }}
    streamingEpisodes {{ title thumbnail }}
    recommendations(perPage: 14, sort: RATING_DESC) {{
      nodes {{ mediaRecommendation {{ ...card }} }}
    }}
  }}
}}
{CARD_FRAGMENT}
"#
    );

    let data = gql(state, &query, json!({ "id": id })).await?;
    let media = &data["Media"];

    if media.is_null() {
        return Err("title not found".to_string());
    }

    let studios: Vec<String> = media["studios"]["edges"]
        .as_array()
        .map(|list| {
            list.iter()
                .filter_map(|edge| edge["node"]["name"].as_str().map(str::to_string))
                .collect()
        })
        .unwrap_or_default();

    let base = card(media);
    let mut out = base;
    if let Value::Object(ref mut map) = out {
        map.insert("romaji".into(), media["title"]["romaji"].clone());
        map.insert("nativeTitle".into(), media["title"]["native"].clone());
        map.insert(
            "synonyms".into(),
            Value::Array(
                media["synonyms"]
                    .as_array()
                    .cloned()
                    .unwrap_or_default(),
            ),
        );
        map.insert(
            "description".into(),
            Value::String(clean_html(media["description"].as_str().unwrap_or(""))),
        );
        map.insert(
            "streamingEpisodes".into(),
            Value::Array(streaming_episodes(media)),
        );
        map.insert("studio".into(), Value::String(studios.join(", ")));
        map.insert("recommendations".into(), Value::Array(recommendations(media)));
    }
    Ok(out)
}

#[tauri::command]
pub async fn media_detail(state: State<'_, AppState>, id: i64) -> Result<Value, String> {
    let key = format!("detail:{id}");
    if let Some(hit) = state.cached(&key, Duration::from_secs(1800)) {
        return Ok(hit);
    }
    let value = detail_inner(&state, id).await?;
    state.store(&key, &value);
    Ok(value)
}

#[tauri::command]
pub async fn airing_schedule(state: State<'_, AppState>) -> Result<Value, String> {
    let key = "schedule:week";
    if let Some(hit) = state.cached(key, Duration::from_secs(600)) {
        return Ok(hit);
    }

    let query = r#"
query ($from: Int, $to: Int, $page: Int) {
  Page(page: $page, perPage: 50) {
    airingSchedules(airingAt_greater: $from, airingAt_lesser: $to, sort: TIME) {
      episode
      airingAt
      media {
        id
        title { english romaji native }
        coverImage { extraLarge color }
        bannerImage
        format
        episodes
        status
        averageScore
        genres
      }
    }
  }
}
"#;
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    // 50 rows only covers two or three days of a busy season; walk up to
    // three pages so the whole rolling week has entries.
    let mut rows: Vec<Value> = Vec::new();
    for page in 1..=3 {
        let data = gql(
            &state,
            query,
            // From the top of today (UTC) so today's column is complete.
            json!({ "from": now - (now % 86400), "to": now + 7 * 86400, "page": page }),
        )
        .await?;
        let list = data["Page"]["airingSchedules"].as_array();
        let count = list.map(|l| l.len()).unwrap_or(0);
        if let Some(list) = list {
            for row in list {
                let media = &row["media"];
                if media.is_null() {
                    continue;
                }
                rows.push(json!({
                    "anime": card(media),
                    "episode": row["episode"].as_i64().unwrap_or(1),
                    "airingAt": row["airingAt"].as_i64().unwrap_or(0),
                }));
            }
        }
        if count < 50 {
            break;
        }
    }

    let value = json!({ "rows": rows, "generatedAt": now });
    state.store(key, &value);
    Ok(value)
}

#[tauri::command]
pub async fn resolve_stream(
    state: State<'_, AppState>,
    title: String,
    episode: u32,
    mode: String,
    alt: Option<Vec<String>>,
    duration_min: Option<u32>,
    anilist_id: Option<i64>,
) -> Result<Value, String> {
    let key = format!("stream:{}:{episode}:{mode}", title.to_lowercase());
    if let Some(hit) = state.cached(&key, Duration::from_secs(900)) {
        return Ok(hit);
    }

    let mut titles = vec![title];
    if let Some(list) = alt {
        for entry in list {
            let trimmed = entry.trim().to_string();
            if !trimmed.is_empty() && !titles.iter().any(|known| known.eq_ignore_ascii_case(&trimmed)) {
                titles.push(trimmed);
            }
        }
    }

    let expected_secs = duration_min.unwrap_or(0) as u64 * 60;
    // Miruro is keyed by the AniList id, so the copy it returns is the show
    // the page names. The old gogoanime/megaplay path recycled old episode
    // ids onto other series (One Piece ep 1 came back as Hanako-kun) and is
    // no longer used to resolve playback.
    let label = titles.first().map(String::as_str).unwrap_or("this title");
    let mut value = match crate::miruro::resolve(
        state.client(),
        anilist_id,
        &titles,
        episode,
        &mode,
        expected_secs,
    )
    .await
    {
        Some(found) => found,
        None => {
            return Err(format!(
                "Episode {episode} of {label} isn't on the stream source yet. Try another episode, or retry in a moment."
            ));
        }
    };
    if let Value::Object(ref mut map) = value {
        map.insert("proxy".to_string(), Value::String(state.proxy_base.clone()));
        map.insert("proxyToken".to_string(), Value::String(state.proxy_token.clone()));
    }
    state.store(&key, &value);
    Ok(value)
}
