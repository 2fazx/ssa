// Native taste engine: profile insights, ranked recommendations and catalog
// search scoring. Pure functions over JSON so the Tauri shell computes them in
// Rust and the webview only renders the result.
//
// Input shapes
//   state      the desktop state object (profiles, prefs[`progress:<pid>`],
//              likes, ratings, watchlist, history)
//   catalog    lite anime rows: { id, title, altTitles[], genres[], studio,
//              year, score, popularity, format, ageRank, synopsis }
//   profileId  active profile id
//   kidsCap    Some(max age rank) for a kids profile, None for the full catalog
//   knownIds   catalog ids the profile already liked/rated/watched/listed
//   limit      max recommendations (clamped 1..=40)

use serde::Serialize;
use serde_json::Value;
use std::collections::{HashMap, HashSet};

const COMPLETE_RATIO: f64 = 0.92;
const GENRE_LIKE: f64 = 3.0;
const GENRE_COMPLETE: f64 = 1.0;
const GENRE_STARTED: f64 = 0.4;
const GENRE_RATING_FLOOR: f64 = 0.6;
const STUDIO_LIKE: f64 = 2.0;
const STUDIO_COMPLETE: f64 = 0.7;
const STUDIO_STARTED: f64 = 0.3;
const STUDIO_RATING_FLOOR: f64 = 0.4;
const SCORE_WEIGHT: f64 = 0.014;
const POP_WEIGHT: f64 = 0.5;
const DEFAULT_AGE_RANK: i64 = 13;
const DAY_MS: i64 = 86_400_000;

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct NamedWeight {
    pub name: String,
    pub weight: f64,
    pub count: u32,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct Rec {
    pub id: i64,
    /// Match strength, 0–100 relative to the strongest candidate.
    pub score: i64,
    pub reason: String,
    pub shared_genres: Vec<String>,
}

#[derive(Serialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TasteReport {
    pub generated_at: i64,
    pub cold_start: bool,
    pub recap: String,
    pub minutes_watched: i64,
    pub minutes_this_week: i64,
    pub episodes_started: i64,
    pub episodes_completed: i64,
    pub titles_started: i64,
    pub likes: i64,
    pub ratings: i64,
    pub avg_rating: f64,
    pub watchlist: i64,
    pub streak_days: i64,
    pub top_genres: Vec<NamedWeight>,
    pub top_studios: Vec<NamedWeight>,
    pub recommendations: Vec<Rec>,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub id: i64,
    pub score: i64,
}

fn str_field<'a>(value: &'a Value, key: &str) -> &'a str {
    value.get(key).and_then(Value::as_str).unwrap_or("")
}

fn num_field(value: &Value, key: &str) -> f64 {
    value.get(key).and_then(Value::as_f64).unwrap_or(0.0)
}

fn int_field(value: &Value, key: &str) -> i64 {
    value
        .get(key)
        .and_then(|v| v.as_i64().or_else(|| v.as_f64().map(|f| f as i64)))
        .unwrap_or(0)
}

fn id_of(value: &Value) -> i64 {
    value
        .get("id")
        .and_then(|v| v.as_i64().or_else(|| v.as_f64().map(|f| f as i64)))
        .or_else(|| {
            value
                .get("animeId")
                .and_then(|v| v.as_i64().or_else(|| v.as_f64().map(|f| f as i64)))
        })
        .unwrap_or(0)
}

fn string_list(value: &Value, key: &str) -> Vec<String> {
    value
        .get(key)
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(|item| item.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default()
}

/// A catalog row is usable when it has a positive id and a non-empty title.
fn lite_of(value: &Value) -> Option<Lite> {
    let id = id_of(value);
    let title = str_field(value, "title").trim();
    if id <= 0 || title.is_empty() {
        return None;
    }
    let age = int_field(value, "ageRank");
    Some(Lite {
        id,
        title: title.to_lowercase(),
        alt_titles: string_list(value, "altTitles").iter().map(|s| s.to_lowercase()).collect(),
        genres: string_list(value, "genres"),
        studio: str_field(value, "studio").trim().to_string(),
        score: num_field(value, "score"),
        popularity: num_field(value, "popularity"),
        age_rank: if age > 0 { age } else { DEFAULT_AGE_RANK },
    })
}

struct Lite {
    id: i64,
    title: String,
    alt_titles: Vec<String>,
    genres: Vec<String>,
    studio: String,
    score: f64,
    popularity: f64,
    age_rank: i64,
}

fn round1(value: f64) -> f64 {
    (value * 10.0).round() / 10.0
}

fn round2(value: f64) -> f64 {
    (value * 100.0).round() / 100.0
}

/// Per-profile progress bucket: `prefs["progress:<pid>"][animeId] -> row`.
fn progress_rows<'a>(state: &'a Value, profile_id: &str) -> Vec<&'a Value> {
    let key = format!("progress:{profile_id}");
    state
        .get("prefs")
        .and_then(|prefs| prefs.get(&key))
        .and_then(Value::as_object)
        .map(|bucket| bucket.values().collect())
        .unwrap_or_default()
}

fn rows_for_profile<'a>(state: &'a Value, key: &str, profile_id: &str) -> Vec<&'a Value> {
    state
        .get(key)
        .and_then(Value::as_array)
        .map(|rows| {
            rows.iter()
                .filter(|row| row.get("profile").and_then(Value::as_str) == Some(profile_id))
                .collect()
        })
        .unwrap_or_default()
}

/// Genres ride along either as `meta` (likes/watchlist snapshots) or
/// `anime` (progress snapshots) — fall back to the row itself for flat rows.
fn row_genres_of(row: &Value) -> Vec<String> {
    if let Some(meta) = row.get("meta") {
        let genres = row_genres(meta);
        if !genres.is_empty() {
            return genres;
        }
    }
    if let Some(anime) = row.get("anime") {
        let genres = row_genres(anime);
        if !genres.is_empty() {
            return genres;
        }
    }
    row_genres(row)
}

/// Genres of a row as stored with a progress entry.
fn row_genres(row: &Value) -> Vec<String> {
    string_list(row, "genres")
}

/// True when a state row belongs to the active profile (rows written before
/// profiles existed carry no `profile` field and belong to everyone).
fn row_in_profile(row: &Value, profile_id: &str) -> bool {
    match row.get("profile").and_then(Value::as_str) {
        Some(owner) => owner == profile_id,
        None => true,
    }
}

/// Metadata for an id referenced by the profile's state but absent from the
/// catalog payload (shallow progress/watchlist snapshots carry title, genres,
/// year, score and ageRank).
struct Meta {
    genres: Vec<String>,
    finished: bool,
    started: bool,
    age_rank: i64,
}

fn collect_meta(state: &Value, profile_id: &str, report_meta: &mut HashMap<i64, Meta>) {
    let mut visit = |row: &Value, finished: bool, started: bool| {
        let id = id_of(row);
        if id <= 0 {
            return;
        }
        let entry = report_meta.entry(id).or_insert_with(|| Meta {
            genres: Vec::new(),
            finished: false,
            started: false,
            age_rank: 0,
        });
        for genre in row_genres(row) {
            if !entry.genres.contains(&genre) {
                entry.genres.push(genre);
            }
        }
        let age = int_field(row, "ageRank");
        if age > 0 {
            entry.age_rank = age;
        }
        entry.finished |= finished;
        entry.started |= started;
    };

    let bucket_key = format!("progress:{profile_id}");
    if let Some(rows) = state
        .get("prefs")
        .and_then(|prefs| prefs.get(&bucket_key))
        .and_then(Value::as_object)
    {
        for row in rows.values() {
            let completed = row.get("completed").and_then(Value::as_bool).unwrap_or(false);
            if let Some(meta) = row.get("meta") {
                visit(meta, completed, !completed);
            } else {
                visit(row, completed, !completed);
            }
        }
    }
    if let Some(rows) = state.get("progress").and_then(Value::as_array) {
        for row in rows {
            if !row_in_profile(row, profile_id) {
                continue;
            }
            let completed = row.get("completed").and_then(Value::as_bool).unwrap_or(false);
            visit(row, completed, !completed);
        }
    }
    if let Some(rows) = state.get("likes").and_then(Value::as_array) {
        for row in rows {
            if !row_in_profile(row, profile_id) {
                continue;
            }
            // Only shallow snapshots ride along on likes; full catalog rows
            // are looked up from `catalog` instead.
            if let Some(meta) = row.get("meta") {
                visit(meta, false, false);
            }
        }
    }
    if let Some(rows) = state.get("watchlist").and_then(Value::as_array) {
        for row in rows {
            if !row_in_profile(row, profile_id) {
                continue;
            }
            if let Some(meta) = row.get("meta") {
                let status = str_field(row, "status");
                let finished = status == "COMPLETED";
                visit(meta, finished, false);
            }
        }
    }
}

/// Core computation shared by the `taste_engine` command and unit tests.
pub fn taste_report(
    state: &Value,
    profile_id: &str,
    kids_cap: Option<i64>,
    catalog: &[Value],
    known_ids: &[i64],
    limit: usize,
    now: i64,
) -> TasteReport {
    let limit = limit.clamp(1, 40);
    let rows = progress_rows(state, profile_id);

    // ── watch statistics ─────────────────────────────────────────────────
    let mut minutes_watched = 0.0f64;
    let mut minutes_this_week = 0.0f64;
    let week_floor = now - 7 * DAY_MS;
    let mut episodes_started = 0i64;
    let mut episodes_completed = 0i64;
    let mut titles: HashSet<i64> = HashSet::new();
    let mut days: HashSet<i64> = HashSet::new();

    for row in &rows {
        let anime_id = id_of(row);
        let position = num_field(row, "positionSec").max(0.0);
        let duration = num_field(row, "durationSec").max(0.0);
        let explicit_complete = row.get("completed").and_then(Value::as_bool).unwrap_or(false);
        let complete = explicit_complete || (duration > 0.0 && position / duration >= COMPLETE_RATIO);
        if anime_id > 0 {
            titles.insert(anime_id);
        }
        let effective = if complete && duration > 0.0 {
            duration
        } else if complete && position > 0.0 {
            position
        } else {
            position.min(if duration > 0.0 { duration } else { position })
        };
        if effective <= 0.0 {
            continue;
        }
        episodes_started += 1;
        if complete {
            episodes_completed += 1;
        }
        let minutes = effective / 60.0;
        minutes_watched += minutes;
        let updated = int_field(row, "updatedAt");
        if updated >= week_floor {
            minutes_this_week += minutes;
            days.insert(updated.div_euclid(DAY_MS));
        }
    }
    let titles_started = titles.len() as i64;

    // Streak: consecutive days (UTC) with activity ending today or yesterday.
    let today = now.div_euclid(DAY_MS);
    let mut streak_days = 0i64;
    let mut cursor = if days.contains(&today) {
        today
    } else if days.contains(&(today - 1)) {
        today - 1
    } else {
        i64::MIN
    };
    while cursor != i64::MIN && days.contains(&cursor) {
        streak_days += 1;
        cursor -= 1;
    }

    let likes_rows = rows_for_profile(state, "likes", profile_id);
    let rating_rows = rows_for_profile(state, "ratings", profile_id);
    let watchlist_rows = rows_for_profile(state, "watchlist", profile_id);

    let mut rating_sum = 0.0f64;
    let mut rating_count = 0u32;
    for row in &rating_rows {
        let score = num_field(row, "score");
        if score > 0.0 {
            rating_sum += score;
            rating_count += 1;
        }
    }
    let avg_rating = if rating_count > 0 {
        round1(rating_sum / f64::from(rating_count))
    } else {
        0.0
    };

    // ── metadata lookup for every referenced id ──────────────────────────
    let mut meta: HashMap<i64, Meta> = HashMap::new();
    for row in &rows {
        let id = id_of(row);
        if id <= 0 {
            continue;
        }
        let completed = row.get("completed").and_then(Value::as_bool).unwrap_or(false);
        let entry = meta.entry(id).or_insert_with(|| Meta {
            genres: Vec::new(),
            finished: false,
            started: false,
            age_rank: 0,
        });
        for g in row_genres_of(row) {
            if !entry.genres.contains(&g) {
                entry.genres.push(g);
            }
        }
        entry.finished |= completed;
        entry.started |= !completed;
    }
    collect_meta(state, profile_id, &mut meta);

    let mut lite_by_id: HashMap<i64, Lite> = HashMap::new();
    for row in catalog {
        if let Some(lite) = lite_of(row) {
            lite_by_id.insert(lite.id, lite);
        }
    }

    let liked_ids: HashSet<i64> = likes_rows.iter().map(|r| id_of(r)).filter(|id| *id > 0).collect();
    let rated_ids: HashSet<i64> = rating_rows.iter().map(|r| id_of(r)).filter(|id| *id > 0).collect();
    for id in liked_ids.iter().chain(rated_ids.iter()) {
        let entry = meta.entry(*id).or_insert_with(|| Meta {
            genres: Vec::new(),
            finished: false,
            started: false,
            age_rank: 0,
        });
        entry.finished = true;
    }
    // Likes/ratings rows carry only ids; pull genres from the catalog payload.
    for (id, entry) in meta.iter_mut() {
        if entry.genres.is_empty() {
            if let Some(lite) = lite_by_id.get(id) {
                entry.genres = lite.genres.clone();
            }
        }
    }

    // ── taste weights ────────────────────────────────────────────────────
    let mut genre_weight: HashMap<String, f64> = HashMap::new();
    let mut genre_count: HashMap<String, u32> = HashMap::new();
    let mut studio_weight: HashMap<String, f64> = HashMap::new();
    let mut studio_count: HashMap<String, u32> = HashMap::new();
    let mut signals = 0i64;

    let mut add_genres = |genres: &[String], weight: f64, count_this: bool| {
        for genre in genres {
            *genre_weight.entry(genre.clone()).or_insert(0.0) += weight;
            if count_this {
                *genre_count.entry(genre.clone()).or_insert(0) += 1;
            }
        }
    };
    let mut add_studio = |studio: &str, weight: f64, count_this: bool| {
        if studio.is_empty() || studio.to_lowercase().contains("unknown") {
            return;
        }
        *studio_weight.entry(studio.to_string()).or_insert(0.0) += weight;
        if count_this {
            *studio_count.entry(studio.to_string()).or_insert(0) += 1;
        }
    };

    for id in &liked_ids {
        if let Some(entry) = meta.get(id) {
            add_genres(&entry.genres, GENRE_LIKE, true);
            signals += 1;
        }
    }
    for row in &rating_rows {
        let id = id_of(row);
        let score = num_field(row, "score");
        if score <= 0.0 {
            continue;
        }
        signals += 1;
        if let Some(entry) = meta.get(&id) {
            add_genres(&entry.genres, (score - 5.5) * GENRE_RATING_FLOOR, false);
        }
        if let Some(lite) = lite_by_id.get(&id) {
            add_studio(&lite.studio, (score - 5.5) * STUDIO_RATING_FLOOR, false);
        }
    }
    for row in &rows {
        let id = id_of(row);
        let Some(entry) = meta.get(&id) else { continue };
        let position = num_field(row, "positionSec");
        let duration = num_field(row, "durationSec");
        let complete = entry.finished
            || row.get("completed").and_then(Value::as_bool).unwrap_or(false)
            || (duration > 0.0 && position / duration >= COMPLETE_RATIO);
        if complete {
            add_genres(&entry.genres, GENRE_COMPLETE, true);
            signals += 1;
        } else if position > 0.0 || row.get("started").and_then(Value::as_bool).unwrap_or(false) {
            add_genres(&entry.genres, GENRE_STARTED, true);
            signals += 1;
        }
    }
    for row in &watchlist_rows {
        let id = id_of(row);
        let status = str_field(row, "status");
        let completed = status == "COMPLETED";
        if let Some(entry) = meta.get(&id) {
            let weight = if completed { GENRE_COMPLETE } else { GENRE_STARTED };
            add_genres(&entry.genres, weight, false);
        }
        if completed {
            signals += 1;
        }
    }

    // Studios come from the catalog rows for every id the profile touched.
    for id in liked_ids.iter().chain(rated_ids.iter()) {
        if let Some(lite) = lite_by_id.get(id) {
            add_studio(&lite.studio, STUDIO_LIKE, true);
        }
    }
    {
        let mut per_anime_complete: HashSet<i64> = HashSet::new();
        let mut per_anime_started: HashSet<i64> = HashSet::new();
        for row in &rows {
            let id = id_of(row);
            let position = num_field(row, "positionSec");
            let duration = num_field(row, "durationSec");
            let complete = meta.get(&id).map(|m| m.finished).unwrap_or(false)
                || row.get("completed").and_then(Value::as_bool).unwrap_or(false)
                || (duration > 0.0 && position / duration >= COMPLETE_RATIO);
            if complete {
                per_anime_complete.insert(id);
            } else if position > 0.0 {
                per_anime_started.insert(id);
            }
        }
        for (id, lite) in &lite_by_id {
            if per_anime_complete.contains(id) || watchlist_rows.iter().any(|r| id_of(r) == *id && str_field(r, "status") == "COMPLETED") {
                add_studio(&lite.studio, STUDIO_COMPLETE, true);
            } else if per_anime_started.contains(id) || watchlist_rows.iter().any(|r| id_of(r) == *id) {
                add_studio(&lite.studio, STUDIO_STARTED, false);
            }
        }
    }

    let mut top_genres: Vec<NamedWeight> = genre_weight
        .iter()
        .filter(|(_, w)| **w > 0.05)
        .map(|(name, weight)| NamedWeight {
            name: name.clone(),
            weight: round2(*weight),
            count: *genre_count.get(name).unwrap_or(&0),
        })
        .collect();
    top_genres.sort_by(|a, b| {
        b.weight
            .partial_cmp(&a.weight)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then(b.count.cmp(&a.count))
            .then(a.name.cmp(&b.name))
    });
    top_genres.truncate(6);

    let mut top_studios: Vec<NamedWeight> = studio_weight
        .iter()
        .filter(|(_, w)| **w > 0.05)
        .map(|(name, weight)| NamedWeight {
            name: name.clone(),
            weight: round2(*weight),
            count: *studio_count.get(name).unwrap_or(&0),
        })
        .collect();
    top_studios.sort_by(|a, b| {
        b.weight
            .partial_cmp(&a.weight)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then(b.count.cmp(&a.count))
            .then(a.name.cmp(&b.name))
    });
    top_studios.truncate(4);

    let cold_start = signals == 0;

    // ── recommendations ──────────────────────────────────────────────────
    let mut excluded: HashSet<i64> = known_ids.iter().copied().collect();
    excluded.extend(liked_ids.iter().copied());
    excluded.extend(rated_ids.iter().copied());
    excluded.extend(titles.iter().copied());
    for row in &watchlist_rows {
        excluded.insert(id_of(row));
    }

    let mut recommendations: Vec<Rec> = Vec::new();
    if !cold_start {
        let mut scored: Vec<(f64, i64, Vec<String>)> = Vec::new();
        for row in catalog {
            let Some(lite) = lite_of(row) else { continue };
            if excluded.contains(&lite.id) {
                continue;
            }
            if let Some(cap) = kids_cap {
                if lite.age_rank > cap {
                    continue;
                }
            }
            let mut affinity = 0.0f64;
            let mut shared: Vec<String> = Vec::new();
            for genre in &lite.genres {
                let w = genre_weight.get(genre).copied().unwrap_or(0.0);
                if w > 0.0 {
                    // Square root keeps one strong genre from drowning the rest.
                    affinity += w.sqrt();
                    shared.push(genre.clone());
                }
            }
            let studio = studio_weight.get(&lite.studio).copied().unwrap_or(0.0);
            if studio > 0.0 {
                affinity += studio * 0.8;
            }
            if affinity <= 0.0 {
                continue;
            }
            let quality = (lite.score.clamp(0.0, 100.0) / 100.0 - 0.6) * SCORE_WEIGHT;
            let pop = (lite.popularity.max(0.0) + 1.0).log10() * POP_WEIGHT * 0.1;
            let total = affinity + quality + pop;
            if total <= 0.0 {
                continue;
            }
            shared.sort_by(|a, b| {
                let wa = genre_weight.get(a).copied().unwrap_or(0.0);
                let wb = genre_weight.get(b).copied().unwrap_or(0.0);
                wb.partial_cmp(&wa).unwrap_or(std::cmp::Ordering::Equal).then(a.cmp(b))
            });
            scored.push((total, lite.id, shared));
        }
        scored.sort_by(|a, b| {
            b.0.partial_cmp(&a.0)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then(a.1.cmp(&b.1))
        });
        let top_score = scored.first().map(|r| r.0).unwrap_or(0.0).max(0.0001);
        scored.truncate(limit);
        for (raw, id, shared) in scored {
            let Some(lite) = lite_by_id.get(&id) else { continue };
            let pct = ((raw / top_score).clamp(0.0, 1.0) * 100.0).round() as i64;
            let mut rec = Rec {
                id,
                score: pct,
                reason: String::new(),
                shared_genres: shared,
            };
            rec.reason = rec_reason(&rec, lite, &genre_weight, &studio_weight);
            recommendations.push(rec);
        }
    }

    // ── recap ────────────────────────────────────────────────────────────
    let likes = liked_ids.len() as i64;
    let recap = build_recap(
        cold_start,
        minutes_watched,
        episodes_started,
        episodes_completed,
        likes,
        i64::from(rating_count),
        avg_rating,
        &top_genres,
    );

    TasteReport {
        generated_at: now,
        cold_start,
        recap,
        minutes_watched: minutes_watched.round() as i64,
        minutes_this_week: minutes_this_week.round() as i64,
        episodes_started,
        episodes_completed,
        titles_started,
        likes,
        ratings: i64::from(rating_count),
        avg_rating,
        watchlist: watchlist_rows.len() as i64,
        streak_days,
        top_genres,
        top_studios,
        recommendations,
    }
}

fn rec_reason(
    rec: &Rec,
    lite: &Lite,
    genre_weight: &HashMap<String, f64>,
    studio_weight: &HashMap<String, f64>,
) -> String {
    let mut best_genre: Option<(&String, f64)> = None;
    for genre in &rec.shared_genres {
        let w = genre_weight.get(genre).copied().unwrap_or(0.0);
        if best_genre.map(|(_, bw)| w > bw).unwrap_or(true) {
            best_genre = Some((genre, w));
        }
    }
    let studio = studio_weight.get(&lite.studio).copied().unwrap_or(0.0);
    if let Some((genre, gw)) = best_genre {
        if studio > 0.0 && studio >= gw * 0.6 {
            return format!("Loved in {} · you like {}", lite.studio, genre);
        }
        let others = rec.shared_genres.len().saturating_sub(1);
        if others > 0 {
            return format!("You like {genre} +{others} more");
        }
        return format!("You like {genre}");
    }
    if studio > 0.0 {
        return format!("From {} — a studio in your keepers", lite.studio);
    }
    format!("Rising pick with {:.0}% community score", lite.score)
}

fn build_recap(
    cold_start: bool,
    minutes_watched: f64,
    episodes_started: i64,
    episodes_completed: i64,
    likes: i64,
    ratings: i64,
    avg_rating: f64,
    top_genres: &[NamedWeight],
) -> String {
    if cold_start {
        return "Like, rate or watch a few titles and the Rust engine starts learning your taste.".to_string();
    }
    let mut parts: Vec<String> = Vec::new();
    if minutes_watched >= 60.0 {
        let hours = minutes_watched / 60.0;
        parts.push(format!(
            "You've watched {hours:.1} hours across {episodes_started} episode{}.",
            if episodes_started == 1 { "" } else { "s" }
        ));
    } else if minutes_watched > 0.0 {
        parts.push(format!(
            "You've logged {:.0} minutes across {episodes_started} episode{}.",
            minutes_watched,
            if episodes_started == 1 { "" } else { "s" }
        ));
    }
    let mut social: Vec<String> = Vec::new();
    if likes > 0 {
        social.push(format!("{likes} like{}", if likes == 1 { "" } else { "s" }));
    }
    if ratings > 0 {
        social.push(format!(
            "{ratings} rating{} (avg {avg_rating}/10)",
            if ratings == 1 { "" } else { "s" }
        ));
    }
    if !social.is_empty() {
        parts.push(format!("So far: {}.", social.join(" and ")));
    }
    if let Some(first) = top_genres.first() {
        let lead = match top_genres.get(1) {
            Some(second) => format!("{} and {} lead your taste", first.name, second.name),
            None => format!("{} leads your taste", first.name),
        };
        parts.push(if episodes_completed > episodes_started / 2 {
            format!("{lead} — and you finish what you start.")
        } else {
            format!("{lead}.")
        });
    }
    parts.join(" ")
}

/// Rank a catalog against a free-text query. Mirrors the overlay's scoring:
/// exact title 200, prefix 70, contains 50, alt title 40, genre 25, studio 25,
/// synopsis 8, plus 30 when every whitespace token appears in the title.
/// The exact-title base is deliberately above prefix + alt + genre bonuses so
/// a perfect title match always surfaces first.
#[tauri::command]
pub fn search_rank(query: String, catalog: Vec<Value>) -> Vec<SearchHit> {
    let q = query.trim().to_lowercase();
    if q.is_empty() {
        return Vec::new();
    }
    search_hits(&q, &catalog, 10)
}

fn search_hits(query: &str, catalog: &[Value], limit: usize) -> Vec<SearchHit> {
    let tokens: Vec<&str> = query.split_whitespace().filter(|t| !t.is_empty()).collect();
    let mut hits: Vec<(SearchHit, f64)> = Vec::new();
    for row in catalog {
        let Some(lite) = lite_of(row) else { continue };
        let mut score = 0i64;
        if lite.title == query {
            score += 200;
        } else if lite.title.starts_with(query) {
            score += 70;
        } else if lite.title.contains(query) {
            score += 50;
        }
        if lite.alt_titles.iter().any(|t| t.contains(query)) {
            score += 40;
        }
        if lite.genres.iter().any(|g| g.to_lowercase().contains(query)) {
            score += 25;
        }
        if !lite.studio.is_empty() && lite.studio.to_lowercase().contains(query) {
            score += 25;
        }
        let synopsis = str_field(row, "synopsis");
        if !synopsis.is_empty() && synopsis.to_lowercase().contains(query) {
            score += 8;
        }
        if tokens.len() > 1 && tokens.iter().all(|t| lite.title.contains(t)) {
            score += 30;
        }
        if score > 0 {
            hits.push((
                SearchHit { id: lite.id, score },
                lite.popularity,
            ));
        }
    }
    hits.sort_by(|a, b| {
        b.0.score
            .cmp(&a.0.score)
            .then(b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal))
            .then(a.0.id.cmp(&b.0.id))
    });
    hits.truncate(limit);
    hits.into_iter().map(|(hit, _)| hit).collect()
}

#[tauri::command]
pub fn taste_engine(
    state: Value,
    profile_id: String,
    kids_cap: Option<i64>,
    catalog: Vec<Value>,
    known_ids: Option<Vec<i64>>,
    limit: Option<u32>,
    now: Option<i64>,
) -> TasteReport {
    let now = now.unwrap_or_else(|| {
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0)
    });
    let known = known_ids.unwrap_or_default();
    let limit = limit.unwrap_or(18) as usize;
    taste_report(&state, &profile_id, kids_cap, &catalog, &known, limit, now)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn anime(id: i64, title: &str, genres: &[&str], studio: &str, score: f64, pop: f64, age: i64) -> Value {
        json!({
            "id": id, "title": title, "altTitles": [], "genres": genres, "studio": studio,
            "year": 2020, "score": score, "popularity": pop, "format": "TV", "ageRank": age, "synopsis": ""
        })
    }

    #[test]
    fn cold_start_has_no_recommendations() {
        let state = json!({ "profiles": [{"id": "p1"}], "prefs": {}, "likes": [], "ratings": [], "watchlist": [] });
        let catalog = vec![anime(1, "Alpha", &["Action"], "Studio A", 80.0, 50_000.0, 13)];
        let report = taste_report(&state, "p1", None, &catalog, &[], 10, 1_700_000_000_000);
        assert!(report.cold_start);
        assert!(report.recommendations.is_empty());
        assert!(report.recap.contains("Rust engine"));
        assert_eq!(report.minutes_watched, 0);
    }

    #[test]
    fn likes_drive_genre_ranked_recommendations() {
        let state = json!({
            "profiles": [{"id": "p1"}, {"id": "p2"}],
            "prefs": { "progress:p1": {}, "progress:p2": {} },
            "likes": [ { "animeId": 1, "profile": "p1" }, { "animeId": 2, "profile": "p2" } ],
            "ratings": [],
            "watchlist": []
        });
        // p2 likes a Romance title; it must not leak into p1's profile.
        let catalog = vec![
            anime(1, "Liked Action", &["Action", "Ninja"], "Studio A", 82.0, 900_000.0, 13),
            anime(2, "Other Profile", &["Romance"], "Studio B", 85.0, 800_000.0, 13),
            anime(3, "Action Mid", &["Action"], "Studio C", 70.0, 100_000.0, 13),
            anime(4, "Romance Candidate", &["Romance"], "Studio D", 90.0, 500_000.0, 13),
            anime(5, "Action Weak", &["Action"], "Studio E", 55.0, 1_000.0, 13),
            anime(6, "Unrelated", &["Sports"], "Studio F", 95.0, 2_000_000.0, 13),
        ];
        let report = taste_report(&state, "p1", None, &catalog, &[], 10, 1_700_000_000_000);
        assert!(!report.cold_start);
        assert_eq!(report.likes, 1);
        let ids: Vec<i64> = report.recommendations.iter().map(|r| r.id).collect();
        assert_eq!(ids, vec![3, 5]);
        assert_eq!(report.recommendations[0].score, 100);
        assert!(report.recommendations[0].score >= report.recommendations[1].score);
        assert!(report.recommendations[0].reason.contains("Action"));
        assert_eq!(report.top_genres[0].name, "Action");
        assert_eq!(report.top_genres[0].count, 1);
        assert!(report.top_genres.iter().all(|g| g.name != "Romance"));
        assert!(report.recap.contains("Action"));
    }

    #[test]
    fn low_rating_pushes_genre_down_and_kids_cap_filters() {
        let state = json!({
            "profiles": [{"id": "k"}],
            "prefs": {},
            "likes": [],
            "ratings": [
                { "animeId": 1, "score": 2, "profile": "k" },
                { "animeId": 2, "score": 10, "profile": "k" }
            ],
            "watchlist": []
        });
        let catalog = vec![
            anime(1, "Rated Low", &["Horror"], "Studio H", 70.0, 500_000.0, 13),
            anime(2, "Rated High", &["Comedy"], "Studio K", 80.0, 400_000.0, 13),
            anime(3, "Comedy Kid Safe", &["Comedy"], "Studio M", 76.0, 300_000.0, 13),
            anime(4, "Comedy Mature", &["Comedy"], "Studio M", 90.0, 900_000.0, 17),
            anime(5, "No Age Rank", &["Comedy"], "Studio N", 74.0, 200_000.0, 0),
        ];
        let report = taste_report(&state, "k", Some(13), &catalog, &[], 10, 1_700_000_000_000);
        let ids: Vec<i64> = report.recommendations.iter().map(|r| r.id).collect();
        assert!(ids.contains(&3));
        assert!(ids.contains(&5), "missing ageRank defaults to TV-14 (13)");
        assert!(!ids.contains(&4), "TV-MA candidate must be filtered for kids");
        assert!(!ids.contains(&1), "rated titles are never recommended back");
        let comedy = report.top_genres.iter().find(|g| g.name == "Comedy").expect("comedy weighted");
        let horror = report.top_genres.iter().find(|g| g.name == "Horror");
        assert!(comedy.weight > 0.0);
        assert!(horror.map(|h| h.weight <= 0.0 || comedy.weight > h.weight).unwrap_or(true));
        assert_eq!(report.avg_rating, 6.0);
        assert_eq!(report.ratings, 2);
    }

    #[test]
    fn insights_totals_and_streak() {
        let now = 1_700_000_000_000i64;
        let day = now.div_euclid(DAY_MS);
        let d0 = day * DAY_MS + 3_600_000;
        let state = json!({
            "profiles": [{"id": "p1"}],
            "prefs": { "progress:p1": {
                "10": { "animeId": 10, "positionSec": 1400, "durationSec": 1440, "completed": true, "updatedAt": d0,
                        "meta": { "genres": ["Action"], "ageRank": 13 } },
                "11": { "animeId": 11, "positionSec": 600, "durationSec": 1440, "completed": false, "updatedAt": d0,
                        "meta": { "genres": ["Drama"], "ageRank": 13 } },
                "12": { "animeId": 12, "positionSec": 300, "durationSec": 1440, "completed": false, "updatedAt": d0 - DAY_MS,
                        "meta": { "genres": ["Drama"], "ageRank": 13 } }
            } },
            "likes": [], "ratings": [], "watchlist": [ { "animeId": 10, "profile": "p1", "status": "WATCHING" } ]
        });
        let report = taste_report(&state, "p1", None, &[], &[], 5, now);
        assert_eq!(report.titles_started, 3);
        assert_eq!(report.episodes_started, 3);
        assert_eq!(report.episodes_completed, 1);
        // 1440 + 600 + 300 seconds = 2340 s = 39 min -> rounds to 0 whole hours
        assert_eq!(report.minutes_watched, 39);
        assert_eq!(report.minutes_this_week, 39);
        assert_eq!(report.streak_days, 2);
        assert_eq!(report.cold_start, false);
        assert_eq!(report.watchlist, 1);
        // Already-watched titles are never recommended.
        assert!(report.recommendations.is_empty());
        assert!(report.recap.contains("episodes"));
    }

    #[test]
    fn known_ids_are_excluded_and_scores_are_percent_of_top() {
        let state = json!({
            "profiles": [{"id": "p1"}], "prefs": {},
            "likes": [ { "animeId": 1, "profile": "p1" } ], "ratings": [], "watchlist": []
        });
        let catalog = vec![
            anime(1, "Seed", &["Action"], "S", 80.0, 900_000.0, 13),
            anime(2, "Best", &["Action"], "S1", 88.0, 800_000.0, 13),
            anime(3, "Known", &["Action"], "S1", 90.0, 800_000.0, 13),
            anime(4, "Smaller", &["Action"], "S2", 70.0, 10_000.0, 13),
        ];
        let report = taste_report(&state, "p1", None, &catalog, &[3], 10, 1_700_000_000_000);
        let ids: Vec<i64> = report.recommendations.iter().map(|r| r.id).collect();
        assert_eq!(ids, vec![2, 4]);
        assert_eq!(report.recommendations[0].score, 100);
        assert!((1..100).contains(&report.recommendations[1].score));
    }

    #[test]
    fn garbage_catalog_rows_are_skipped() {
        let state = json!({
            "profiles": [{"id": "p1"}], "prefs": {},
            "likes": [ { "animeId": 1, "profile": "p1" } ], "ratings": [], "watchlist": []
        });
        let catalog = vec![
            json!({ "title": "No id", "genres": ["Action"] }),
            json!({ "id": 0, "title": "Zero id", "genres": ["Action"] }),
            json!({ "id": 9, "title": "", "genres": ["Action"] }),
            json!(null),
            json!("nonsense"),
            anime(1, "Seed", &["Action"], "S", 80.0, 100.0, 13),
            anime(7, "Real", &["Action"], "S", 80.0, 100.0, 13),
        ];
        let report = taste_report(&state, "p1", None, &catalog, &[], 10, 1_700_000_000_000);
        let ids: Vec<i64> = report.recommendations.iter().map(|r| r.id).collect();
        assert_eq!(ids, vec![7]);
    }

    #[test]
    fn search_rank_orders_exact_before_partial() {
        let catalog = vec![
            json!({ "id": 1, "title": "Naruto Shippuden", "altTitles": ["NARUTO -ナルト- 疾風伝"], "genres": ["Action"], "studio": "Pierrot", "popularity": 500_000.0, "synopsis": "" }),
            json!({ "id": 2, "title": "Naruto", "altTitles": [], "genres": ["Action"], "studio": "Pierrot", "popularity": 400_000.0, "synopsis": "" }),
            json!({ "id": 3, "title": "Boruto", "altTitles": ["Naruto Next Generations"], "genres": ["Action"], "studio": "Pierrot", "popularity": 300_000.0, "synopsis": "" }),
            json!({ "id": 4, "title": "Hidden Leaf", "altTitles": [], "genres": ["Action"], "studio": "Naruto Studio", "popularity": 10_000.0, "synopsis": "" }),
            json!({ "id": 5, "title": "Other Show", "altTitles": [], "genres": ["Romance"], "studio": "X", "popularity": 20_000.0, "synopsis": "A story about naruto ramen." }),
            json!({ "id": 6, "title": "Flame", "altTitles": [], "genres": ["Action"], "studio": "Y", "popularity": 1_000.0, "synopsis": "" }),
        ];
        let hits = search_hits("naruto", &catalog, 10);
        let ids: Vec<i64> = hits.iter().map(|h| h.id).collect();
        assert_eq!(ids[0], 2, "exact title first");
        assert_eq!(ids[1], 1, "prefix match second");
        assert!(ids.contains(&3), "alt-title match ranked");
        assert!(ids.contains(&4), "studio match ranked");
        assert!(ids.contains(&5), "synopsis match ranked");
        assert!(!ids.contains(&6), "non-match excluded");
        let score = |id: i64| hits.iter().find(|h| h.id == id).map(|h| h.score).unwrap_or(0);
        assert_eq!(score(2), 200);
        assert_eq!(score(1), 70 + 40);
        assert_eq!(score(3), 40);
        assert_eq!(score(4), 25);
        assert_eq!(score(5), 8);
    }

    #[test]
    fn search_rank_handles_multi_token_and_empty_query() {
        let catalog = vec![
            json!({ "id": 1, "title": "Attack on Titan", "altTitles": [], "genres": ["Action"], "studio": "", "popularity": 10.0, "synopsis": "" }),
            json!({ "id": 2, "title": "Titan Attackers", "altTitles": [], "genres": ["Action"], "studio": "", "popularity": 10.0, "synopsis": "" }),
            json!({ "id": 3, "title": "Attack", "altTitles": [], "genres": ["Action"], "studio": "", "popularity": 10.0, "synopsis": "" }),
        ];
        let hits = search_hits("attack titan", &catalog, 10);
        let ids: Vec<i64> = hits.iter().map(|h| h.id).collect();
        // Both 1 and 2 contain every token (30 each; tie broken by id);
        // "Attack" is missing the "titan" token and has no phrase match.
        assert_eq!(ids, vec![1, 2]);
        assert!(search_rank("   ".to_string(), catalog).is_empty());
    }

    #[test]
    fn progress_rows_read_anime_snapshot_genres() {
        // Live progress rows carry an `anime` snapshot (not `meta`); genres
        // from that snapshot must feed the taste weights.
        let state = json!({
            "profiles": [{"id": "p1"}],
            "prefs": { "progress:p1": {
                "10": { "animeId": 10, "positionSec": 700, "durationSec": 1440, "completed": false,
                        "updatedAt": 1_700_000_000_000i64,
                        "anime": { "id": 10, "title": "Snap", "genres": ["Action", "Fantasy"], "ageRank": 13 } },
                "11": { "animeId": 11, "positionSec": 1440, "durationSec": 1440, "completed": true,
                        "updatedAt": 1_700_000_000_000i64,
                        "anime": { "id": 11, "title": "Done", "genres": ["Action"], "ageRank": 13 } }
            } },
            "likes": [], "ratings": [], "watchlist": []
        });
        let catalog = vec![
            anime(10, "Snap", &["Action", "Fantasy"], "S", 80.0, 100.0, 13),
            anime(11, "Done", &["Action"], "S", 80.0, 100.0, 13),
            anime(12, "Action Candidate", &["Action"], "T", 84.0, 400_000.0, 13),
        ];
        let report = taste_report(&state, "p1", None, &catalog, &[], 10, 1);
        let action = report.top_genres.iter().find(|g| g.name == "Action").expect("action weighted");
        // started 0.4 + completed 1.0 (progress) + completed 1.0 (watchlist none) -> 1.4
        assert!((action.weight - 1.4).abs() < 0.001, "weight was {}", action.weight);
        assert_eq!(action.count, 2);
        assert!(report.top_genres.iter().any(|g| g.name == "Fantasy"));
        assert_eq!(report.recommendations.first().map(|r| r.id), Some(12));
    }

    #[test]
    fn kids_cap_none_allows_mature_candidates() {
        let state = json!({
            "profiles": [{"id": "p1"}], "prefs": {},
            "likes": [ { "animeId": 1, "profile": "p1" } ], "ratings": [], "watchlist": []
        });
        let catalog = vec![
            anime(1, "Seed", &["Action"], "S", 80.0, 100.0, 13),
            anime(2, "Mature Action", &["Action"], "S", 90.0, 100.0, 17),
        ];
        let adult = taste_report(&state, "p1", None, &catalog, &[], 10, 1);
        assert_eq!(adult.recommendations.len(), 1);
        assert_eq!(adult.recommendations[0].id, 2);
        let kids = taste_report(&state, "p1", Some(13), &catalog, &[], 10, 1);
        assert!(kids.recommendations.is_empty());
    }
}
