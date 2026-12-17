/* SSA desktop — live catalog adapter.
   All AniList data (every anime, every poster) flows through here and is
   normalised into the shape the views already consume. In the Tauri app the
   Rust bridge does the network work; in a plain browser preview we fall back
   to AniList's CORS-enabled GraphQL endpoint. */

(() => {
  "use strict";
  const S = window.SSA;
  const invoke = S.invoke;

  const ANILIST_ENDPOINT = "https://graphql.anilist.co";
  const CACHE = new Map();      // id -> anime
  const BY_SLUG = new Map();    // slug -> anime
  const EPISODES = new Map();   // episodeId -> { anime, season, episode }
  const STREAM_CACHE = new Map(); // `${id}:${ep}:${mode}` -> stream result
  const DETAIL_CACHE = new Map(); // id -> Promise<anime>
  const DETAIL_DONE = new Map();  // id -> anime (enriched)
  const HOME_TTL = 10 * 60 * 1000;
  let homeCache = null;
  let homeAt = 0;

  const FORMAT_LABELS = {
    TV: "TV Series",
    TV_SHORT: "TV Short",
    MOVIE: "Feature Film",
    SPECIAL: "Special",
    OVA: "OVA",
    ONA: "ONA",
    MUSIC: "Music Video",
  };

  const SEASON_TITLES = { WINTER: "Winter", SPRING: "Spring", SUMMER: "Summer", FALL: "Fall" };

  function hashColor(input) {
    let hash = 0;
    for (let i = 0; i < input.length; i += 1) hash = (hash * 31 + input.charCodeAt(i)) | 0;
    const palettes = [
      ["#ff8a2e", "#3a1608"], ["#ff4d8d", "#2b1a4a"], ["#38bdf8", "#0b2a4a"],
      ["#34d399", "#0b3b2e"], ["#a78bfa", "#241448"], ["#fbbf24", "#3a2a08"],
    ];
    return palettes[Math.abs(hash) % palettes.length];
  }

  // AniList descriptions arrive with light HTML (<br>, <b>, entities) even when
  // requested as plain text. Strip tags and decode entities once, at the edge.
  const ENTITIES = {
    amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ",
    mdash: "—", ndash: "–", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“",
  };
  function cleanText(value) {
    if (value == null) return "";
    let text = String(value);
    if (!/[<&]/.test(text)) return text;
    text = text
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/p>\s*<p[^>]*>/gi, "\n\n")
      .replace(/<\/?[a-z][^>]*>/gi, "");
    text = text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code) => {
      if (code[0] === "#") {
        const point = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
        return Number.isFinite(point) && point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : match;
      }
      const hit = ENTITIES[code.toLowerCase()];
      return hit === undefined ? match : hit;
    });
    return text.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  }

  function ageFromGenres(genres, format) {
    const g = (genres || []).map((x) => String(x).toLowerCase());
    if (g.includes("horror") || g.includes("thriller") || g.includes("psychological")) return { ageRating: "TV-16", ageRank: 16 };
    if (format === "MOVIE" || g.includes("action") || g.includes("drama")) return { ageRating: "TV-14", ageRank: 14 };
    if (g.includes("slice of life") || g.includes("comedy") || g.includes("romance")) return { ageRating: "TV-PG", ageRank: 10 };
    return { ageRating: "TV-14", ageRank: 13 };
  }

  function buildEpisodes(raw, animeTitle) {
    const total = Math.max(1, Math.min(6000, Number(raw.episodes) || 1));
    const streaming = new Map();
    (raw.streamingEpisodes || []).forEach((ep) => {
      if (ep && Number.isFinite(Number(ep.number))) streaming.set(Number(ep.number), ep);
    });
    const list = [];
    for (let n = 1; n <= total; n += 1) {
      const known = streaming.get(n);
      list.push({
        id: Number(raw.id) * 10000 + n,
        number: n,
        season: 1,
        title: (known && known.title) || `Episode ${n}`,
        blurb: "",
        thumb: (known && known.thumbnail) || raw.banner || raw.cover || "",
        durationSec: (Number(raw.duration) || 24) * 60,
        arc: raw.format === "MOVIE" ? "Feature Film" : `${FORMAT_LABELS[raw.format] || "TV Series"}`,
        isFiller: false,
        chapters: [],
      });
    }
    return list;
  }

  // Accepts raw AniList rows, Rust bridge rows and compact snapshots
  // (progress / likes metadata) and folds them into one shape.
  function coerce(raw) {
    if (!raw || raw.id == null) return null;
    const t = raw.title;
    const titleObj = t && typeof t === "object" ? t : null;
    return {
      ...raw,
      id: Number(raw.id),
      title: titleObj ? (titleObj.english || titleObj.romaji || titleObj.native || "Untitled") : (t || raw.title || "Untitled"),
      romaji: raw.romaji || (titleObj && titleObj.romaji) || "",
      native: raw.native || raw.nativeTitle || (titleObj && titleObj.native) || "",
      cover: raw.cover || raw.poster || raw.thumb || (raw.coverImage && raw.coverImage.extraLarge) || "",
      color: raw.color || (raw.coverImage && raw.coverImage.color) || "",
      banner: raw.banner !== undefined ? raw.banner : raw.bannerImage,
      description: cleanText(raw.description || raw.synopsis || ""),
      score: raw.score !== undefined && raw.score !== null ? raw.score : raw.averageScore,
      year: raw.year !== undefined && raw.year !== null ? raw.year : raw.seasonYear,
      episodes: raw.episodes !== undefined && raw.episodes !== null ? raw.episodes : raw.episodeCount,
      nextEpisode: raw.nextEpisode || (raw.nextAiringEpisode && raw.nextAiringEpisode.episode) || undefined,
      nextAiringAt: raw.nextAiringAt || (raw.nextAiringEpisode && raw.nextAiringEpisode.airingAt) || undefined,
      duration: raw.duration || (raw.durationMin ? raw.durationMin : undefined),
      popularity: raw.popularity !== undefined ? raw.popularity : raw.seasons ? 1 : 0,
      genres: Array.isArray(raw.genres) ? raw.genres : [],
    };
  }

  function normalize(input) {
    const raw = coerce(input);
    if (!raw) return null;
    const id = Number(raw.id);
    const existing = CACHE.get(id);
    if (existing && !raw.streamingEpisodes && !raw.recommendations) return existing;

    // Progress/watchlist snapshots carry only display fields. They must not
    // shadow the real AniList row (One Piece collapsed to 24 episodes when a
    // saved-progress stub landed in the slug index first).
    const hasCatalogShape = raw.episodes != null || raw.nextEpisode != null
      || raw.streamingEpisodes != null || raw.format != null;
    const genres = Array.isArray(raw.genres) ? raw.genres : (existing ? existing.genres : []);
    const age = ageFromGenres(genres, raw.format);
    const palette = raw.color && raw.color !== "#f47521" ? [raw.color, hashColor(raw.title || String(id))[1]] : hashColor(raw.title || String(id));
    const status = raw.status === "RELEASING" ? "AIRING" : raw.status === "NOT_YET_RELEASED" ? "UPCOMING" : raw.status === "FINISHED" ? "FINISHED" : "FINISHED";
    // AniList leaves `episodes` null for ongoing shows (One Piece, long-running
    // series). Cover at least the next announced episode so those titles stay
    // playable instead of collapsing to a single episode.
    const total = raw.episodes != null
      ? Math.max(1, Number(raw.episodes) || 1)
      : (raw.format === "MOVIE"
        ? 1
        : status === "AIRING"
          ? Math.max(24, Number(raw.nextEpisode) || 24)
          : (status === "UPCOMING" ? 12 : 24));
    const seasonTitle = raw.season && raw.year
      ? `${SEASON_TITLES[raw.season] || raw.season} ${raw.year}`
      : (raw.year ? String(raw.year) : "Season 1");

    const anime = {
      id,
      slug: `a${id}`,
      live: true,
      shallow: !hasCatalogShape,
      title: raw.title || "Untitled",
      romaji: raw.romaji || "",
      native: raw.native || raw.nativeTitle || "",
      altTitles: [
        raw.romaji,
        raw.native || raw.nativeTitle,
        ...(Array.isArray(raw.synonyms) ? raw.synonyms : []),
      ]
        .filter((t) => t && String(t).toLowerCase() !== String(raw.title || "").toLowerCase())
        .filter((t, i, arr) => arr.indexOf(t) === i),
      synopsis: raw.description || (existing && existing.synopsis) || "No synopsis yet. Press play and find out.",
      year: Number(raw.year) || null,
      season: raw.season || "WINTER",
      seasonLabel: raw.season && raw.year ? seasonTitle : "",
      arcs: [seasonTitle],
      status,
      airingLabel: raw.nextAiringAt ? new Date(Number(raw.nextAiringAt) * 1000) : null,
      nextEpisode: raw.nextEpisode || null,
      nextAiringAt: raw.nextAiringAt || null,
      ratingAvg: raw.score ? Math.round(Number(raw.score)) / 10 : (existing ? existing.ratingAvg : 0),
      ageRating: age.ageRating,
      ageRank: age.ageRank,
      audioModes: ["SUB", "DUB"],
      dubbed: true,
      popularity: Number(raw.popularity) || 0,
      studio: raw.studio || (existing && existing.studio) || "",
      genres,
      format: raw.format || "TV",
      formatLabel: FORMAT_LABELS[raw.format] || "TV Series",
      episodeCount: total,
      seasonCount: 1,
      palette,
      poster: raw.cover || (existing && existing.poster) || "",
      banner: raw.banner || (existing && existing.banner) || raw.cover || (existing && existing.poster) || "",
      thumb: raw.cover || (existing && existing.thumb) || "",
      streamingEpisodes: raw.streamingEpisodes || (existing && existing.streamingEpisodes) || [],
      recommendations: raw.recommendations || (existing && existing.recommendations) || [],
      // Episodes array is rebuilt below; keeping the count in sync matters for
      // long-running shows where streamingEpisodes only lists recent drops.
      seasons: [{
        number: 1,
        title: seasonTitle,
        synopsis: raw.description || (existing && existing.synopsis) || "",
        episodes: buildEpisodes({
          id, episodes: total, streamingEpisodes: raw.streamingEpisodes || (existing && existing.streamingEpisodes) || [],
          banner: raw.banner || (existing && existing.banner), cover: raw.cover || (existing && existing.poster),
          format: raw.format, duration: raw.duration || (existing && existing.durationMin) || 24,
        }),
      }],
      durationMin: Number(raw.duration) || (existing && existing.durationMin) || 24,
    };

    CACHE.set(id, anime);
    // Only catalog-shaped rows take the slug; a progress stub must fall
    // through to detail() so the watch page gets the full episode rail.
    if (!anime.shallow) BY_SLUG.set(anime.slug, anime);
    for (const season of anime.seasons) {
      for (const episode of season.episodes) EPISODES.set(episode.id, { anime, season, episode });
    }
    return anime;
  }

  /** Lightweight cache insert used by core when rebuilding progress/likes. */
  function remember(meta) {
    if (!meta || meta.id == null) return null;
    return normalize(meta);
  }

  // ── transport ────────────────────────────────────────────────────────────

  async function fetchJson(url, options) {
    const res = await fetch(url, options);
    if (!res.ok) throw new Error(`AniList ${res.status}`);
    return res.json();
  }

  async function gqlFallback(query, variables) {
    const body = await fetchJson(ANILIST_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ query, variables }),
    });
    if (body.errors) throw new Error(body.errors[0] && body.errors[0].message ? body.errors[0].message : "AniList error");
    return body.data;
  }

  const CARD_FIELDS = `
    id idMal title { english romaji native } coverImage { extraLarge color } bannerImage
    description(asHtml: false) format status episodes duration averageScore popularity
    season seasonYear genres nextAiringEpisode { episode airingAt }
  `;

  async function apiHome(season, year) {
    if (invoke) return invoke("home", { season, year });
    const query = `
      query ($season: MediaSeason, $year: Int) {
        trending: Page(page: 1, perPage: 24) { media(type: ANIME, isAdult: false, sort: TRENDING_DESC) { ${CARD_FIELDS} } }
        popular: Page(page: 1, perPage: 24) { media(type: ANIME, isAdult: false, sort: POPULARITY_DESC) { ${CARD_FIELDS} } }
        season: Page(page: 1, perPage: 24) { media(type: ANIME, isAdult: false, season: $season, seasonYear: $year, sort: POPULARITY_DESC) { ${CARD_FIELDS} } }
        top: Page(page: 1, perPage: 24) { media(type: ANIME, isAdult: false, sort: SCORE_DESC) { ${CARD_FIELDS} } }
        upcoming: Page(page: 1, perPage: 12) { media(type: ANIME, isAdult: false, status: NOT_YET_RELEASED, sort: POPULARITY_DESC) { ${CARD_FIELDS} } }
      }`;
    const data = await gqlFallback(query, { season, year });
    const pick = (key) => (data[key] && data[key].media ? data[key].media : []);
    return {
      trending: pick("trending"), popular: pick("popular"), season: pick("season"), top: pick("top"), upcoming: pick("upcoming"),
      seasonLabel: `${SEASON_TITLES[season] || season} ${year}`,
    };
  }

  async function apiSearch(params) {
    const clean = {};
    Object.keys(params || {}).forEach((k) => {
      if (params[k] !== undefined && params[k] !== null && params[k] !== "") clean[k] = params[k];
    });
    if (invoke) return invoke("search", clean);
    const query = `
      query ($page: Int, $search: String, $genre: String, $season: MediaSeason, $year: Int, $format: MediaFormat, $status: MediaStatus, $sort: [MediaSort]) {
        Page(page: $page, perPage: 50) {
          pageInfo { hasNextPage currentPage }
          media(type: ANIME, isAdult: false, search: $search, genre: $genre, season: $season, seasonYear: $year, format: $format, status: $status, sort: $sort) { ${CARD_FIELDS} }
        }
      }`;
    const variables = {
      page: clean.page || 1,
      sort: [clean.sort || "POPULARITY_DESC"],
    };
    if (clean.query) variables.search = clean.query;
    if (clean.genre) variables.genre = clean.genre;
    if (clean.season) variables.season = clean.season;
    if (clean.year) variables.year = clean.year;
    if (clean.format) variables.format = clean.format;
    if (clean.status) variables.status = clean.status;
    const data = await gqlFallback(query, variables);
    return {
      items: (data.Page && data.Page.media) || [],
      hasNext: Boolean(data.Page && data.Page.pageInfo && data.Page.pageInfo.hasNextPage),
      page: clean.page || 1,
    };
  }

  async function apiDetail(id) {
    if (invoke) return invoke("media_detail", { id: Number(id) });
    const query = `
      query ($id: Int) {
        Media(id: $id, type: ANIME) {
          ${CARD_FIELDS}
          studios(isMain: true) { edges { node { name } } }
          streamingEpisodes { title thumbnail }
          recommendations(perPage: 14, sort: RATING_DESC) { nodes { mediaRecommendation { ${CARD_FIELDS} } } }
        }
      }`;
    const data = await gqlFallback(query, { id: Number(id) });
    const m = data.Media;
    if (!m) throw new Error("Title not found");
    const studios = ((m.studios && m.studios.edges) || []).map((e) => e.node.name).filter(Boolean);
    return {
      ...m,
      title: m.title ? (m.title.english || m.title.romaji || m.title.native) : "Untitled",
      romaji: m.title ? m.title.romaji : "",
      native: m.title ? m.title.native : "",
      cover: m.coverImage ? m.coverImage.extraLarge : "",
      color: m.coverImage ? m.coverImage.color : "#f47521",
      banner: m.bannerImage,
      description: m.description || "",
      score: m.averageScore,
      year: m.seasonYear,
      studio: studios.join(", "),
      recommendations: ((m.recommendations && m.recommendations.nodes) || [])
        .map((n) => n.mediaRecommendation)
        .filter(Boolean)
        .map((r) => ({
          id: r.id, title: r.title ? (r.title.english || r.title.romaji || r.title.native) : "Untitled",
          romaji: r.title ? r.title.romaji : "", native: r.title ? r.title.native : "",
          cover: r.coverImage ? r.coverImage.extraLarge : "", color: r.coverImage ? r.coverImage.color : "#f47521",
          banner: r.bannerImage, description: r.description || "", format: r.format, status: r.status,
          episodes: r.episodes, duration: r.duration, score: r.averageScore, popularity: r.popularity,
          season: r.season, year: r.seasonYear, genres: r.genres, nextEpisode: r.nextAiringEpisode ? r.nextAiringEpisode.episode : null,
          nextAiringAt: r.nextAiringEpisode ? r.nextAiringEpisode.airingAt : null,
        })),
    };
  }

  async function apiSchedule() {
    if (invoke) return invoke("airing_schedule");
    const now = Math.floor(Date.now() / 1000);
    const query = `
      query ($from: Int, $to: Int, $page: Int) {
        Page(page: $page, perPage: 50) {
          airingSchedules(airingAt_greater: $from, airingAt_lesser: $to, sort: TIME) {
            episode airingAt
            media { ${CARD_FIELDS} }
          }
        }
      }`;
    const rows = [];
    // Three pages (150 airings) covers a busy rolling week; stop early when
    // a page comes back short.
    for (let page = 1; page <= 3; page += 1) {
      const data = await gqlFallback(query, { from: now - (now % 86400), to: now + 7 * 86400, page });
      const list = (data.Page && data.Page.airingSchedules) || [];
      for (const r of list) {
        if (r && r.media) rows.push({ anime: r.media, episode: r.episode || 1, airingAt: r.airingAt || 0 });
      }
      if (list.length < 50) break;
    }
    return { rows, generatedAt: now };
  }

  // ── public API ───────────────────────────────────────────────────────────

  function currentSeason() {
    const now = new Date();
    const m = now.getUTCMonth();
    const season = m < 3 ? "WINTER" : m < 6 ? "SPRING" : m < 9 ? "SUMMER" : "FALL";
    return { season, year: now.getUTCFullYear() };
  }

  function catalog() {
    return Array.from(CACHE.values());
  }

  S.live = {
    normalize,
    remember,
    rememberSnapshot(meta) {
      if (!meta || meta.id == null) return;
      if (CACHE.has(Number(meta.id))) return;
      normalize(meta);
    },
    catalog,
    list() {
      return Array.from(CACHE.values()).filter((a) => a && a.live && !a.shallow);
    },
    bySlug(slug) {
      return BY_SLUG.get(slug) || null;
    },
    byId(id) {
      return CACHE.get(Number(id)) || null;
    },
    idFromSlug(slug) {
      const m = /^a(\d+)$/.exec(String(slug || "").trim());
      return m ? Number(m[1]) : 0;
    },
    async ensure(slugOrId) {
      const id = typeof slugOrId === "number" ? slugOrId : S.live.idFromSlug(slugOrId);
      if (!id) return null;
      if (DETAIL_DONE.has(id)) return DETAIL_DONE.get(id);
      return S.live.detail(id);
    },
    async prefetch(ids) {
      const list = Array.from(new Set((ids || []).map(Number).filter(Boolean))).slice(0, 8);
      await Promise.allSettled(list.map((id) => S.live.detail(id)));
    },
    episodeById(id) {
      return EPISODES.get(Number(id)) || null;
    },
    async home(force = false) {
      if (!force && homeCache && Date.now() - homeAt < HOME_TTL) return homeCache;
      const { season, year } = currentSeason();
      const data = await apiHome(season, year);
      const mapList = (list) => (Array.isArray(list) ? list.map(normalize).filter(Boolean) : []);
      homeCache = {
        trending: mapList(data.trending),
        popular: mapList(data.popular),
        season: mapList(data.season),
        top: mapList(data.top),
        upcoming: mapList(data.upcoming),
        seasonLabel: data.seasonLabel || `${SEASON_TITLES[season] || season} ${year}`,
      };
      homeAt = Date.now();
      return homeCache;
    },
    async search(params = {}) {
      const res = await apiSearch(params);
      return {
        items: (res.items || []).map(normalize).filter(Boolean),
        hasNext: Boolean(res.hasNext),
        page: res.page || params.page || 1,
      };
    },
    async searchQuick(query) {
      const res = await apiSearch({ query, page: 1 });
      return (res.items || []).map(normalize).filter(Boolean);
    },
    async detail(slugOrId) {
      const id = typeof slugOrId === "object" && slugOrId ? Number(slugOrId.id) : Number(String(slugOrId).replace(/^a/, ""));
      if (!Number.isFinite(id) || id <= 0) return null;
      if (DETAIL_DONE.has(id)) return DETAIL_DONE.get(id);
      if (DETAIL_CACHE.has(id)) return DETAIL_CACHE.get(id);
      const task = (async () => {
        try {
          const raw = await apiDetail(id);
          const anime = normalize(raw);
          if (anime) {
            DETAIL_DONE.set(id, anime);
            anime.recommendations = (raw.recommendations || []).map(normalize).filter(Boolean);
            anime.streamingEpisodes = raw.streamingEpisodes || [];
            anime.studio = raw.studio || anime.studio;
            // Rebuild episode titles/thumbs now that streamingEpisodes are known.
            const first = anime.seasons[0];
            const streaming = new Map((raw.streamingEpisodes || []).map((ep) => [Number(ep.number), ep]));
            for (const ep of first.episodes) {
              const known = streaming.get(ep.number);
              if (known) {
                if (known.title) ep.title = known.title;
                if (known.thumbnail) ep.thumb = known.thumbnail;
              }
            }
          }
          return anime;
        } catch (err) {
          const cached = CACHE.get(id) || null;
          if (cached) return cached;
          throw err;
        } finally {
          DETAIL_CACHE.delete(id);
        }
      })();
      DETAIL_CACHE.set(id, task);
      return task;
    },
    async schedule() {
      const data = await apiSchedule();
      const rows = (data.rows || []).map((row) => ({
        anime: normalize(row.anime),
        episode: row.episode,
        airingAt: row.airingAt,
      })).filter((row) => row.anime);
      return { rows, generatedAt: data.generatedAt || Math.floor(Date.now() / 1000) };
    },
    async resolveStream(anime, episodeNumber, mode) {
      if (!anime) throw new Error("No title selected");
      const key = `${anime.id}:${episodeNumber}:${mode}`;
      if (STREAM_CACHE.has(key)) return STREAM_CACHE.get(key);
      if (!invoke) throw new Error("Streaming is resolved by the SSA desktop app.");
      const alt = [anime.romaji, anime.native, ...(Array.isArray(anime.synonyms) ? anime.synonyms : []), ...(Array.isArray(anime.altTitles) ? anime.altTitles : [])]
        .filter((t, i, arr) => t && t !== anime.title && arr.indexOf(t) === i)
        .slice(0, 12);
      const data = await invoke("resolve_stream", {
        title: anime.title,
        episode: Number(episodeNumber),
        mode,
        alt,
        durationMin: Number(anime.durationMin) || 0,
        anilistId: Number(anime.id) || 0,
      });
      if (!data || !data.file) throw new Error("No stream returned for this episode");
      const proxy = data.proxy || (S.appInfo && S.appInfo.relay_base) || "";
      const token = data.proxyToken || (S.appInfo && S.appInfo.relay_token) || "";
      const relay = (rawUrl, referer, origin) => {
        const url = String(rawUrl || "");
        if (!proxy || url.startsWith(proxy)) return url;
        let out = `${proxy}/hls?u=${encodeURIComponent(url)}${token ? `&t=${encodeURIComponent(token)}` : ""}`;
        if (referer) out += `&r=${encodeURIComponent(referer)}`;
        if (origin) out += `&o=${encodeURIComponent(origin)}`;
        return out;
      };
      const file = relay(data.file, data.referer, data.origin);
      const result = {
        file,
        upstream: data.file,
        referer: data.referer || "",
        origin: data.origin || "",
        mode: String(data.mode || mode).toUpperCase(),
        dubFallback: Boolean(data.dubFallback),
        source: data.source || "miruro",
        proxy,
        proxyToken: token,
        tracks: (Array.isArray(data.tracks) ? data.tracks : [])
          .filter((t) => t && t.url)
          .map((t) => ({
            url: String(t.url),
            label: String(t.label || "Subtitles"),
            default: Boolean(t.default),
            referer: t.referer || "",
            origin: t.origin || "",
          })),
      };
      STREAM_CACHE.set(key, result);
      return result;
    },
    clearStreamCache() {
      STREAM_CACHE.clear();
    },
    seasonTitles: SEASON_TITLES,
    formatLabels: FORMAT_LABELS,
  };
})();
