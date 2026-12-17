// Builds desktop/ui/catalog.js from the SSA seed data so the standalone desktop
// app ships the exact same 24 originals, 576 episodes, chapters, demo history
// and watchlists as the web stack. No server, no database — the catalog is
// compiled into the app bundle.
//
// Run from the repo root with Node 22.14+ (the --experimental-strip-types flag
// lets Node import the TypeScript seed module directly):
//   node --experimental-strip-types desktop/scripts/export-data.mjs

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..", "..");
const dataPath = join(repoRoot, "seed", "src", "data.ts");
const seedIndexSource = readFileSync(join(repoRoot, "seed", "src", "index.ts"), "utf8");
const demoSource = readFileSync(join(repoRoot, "packages", "providers", "src", "demo.ts"), "utf8");

const seed = await import(pathToFileURL(dataPath).href);
const { SEED_ANIME, GENRE_NAMES, SEED_USERS, SEED_FLAGS } = seed;

// ── helpers mirrored from seed/src/index.ts and providers/src/demo.ts ────────

const EPISODE_WORDS = [
  "First Light", "The Long Way Down", "Paper Lanterns", "Static and Rain", "Late Reply", "The Quiet Door",
  "Second Signal", "Small Debts", "Open Water", "The Wrong Map", "A Borrowed Name", "Halfway Home",
  "Borrowed Time", "Threads", "The Hard Reset", "Silver Hour", "Everything Louder", "The Turn",
  "Cold Open", "Unsent Letter", "Glass Hour", "Afterimage", "The Last Ordinary Day", "Into the Dark"
];

const EPISODE_BLURBS = [
  "A lead turns into a warning, and the crew has to move before the trail goes cold.",
  "An old promise resurfaces and forces a choice nobody wants to make.",
  "The plan works until the one detail everyone overlooked arrives early.",
  "A quiet conversation reveals more than any of the shouting did.",
  "With the window closing, the team splits up to cover more ground.",
  "The past returns with a receipt, and someone has to pay it."
];

function hashText(text) {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function seasonRank(season) {
  return { WINTER: 1, SPRING: 2, SUMMER: 3, FALL: 4 }[season] ?? 1;
}

function slugify(name) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function ageRank(label) {
  const normalized = label.trim().toUpperCase().replace(/\s+/g, "");
  if (normalized === "G" || normalized === "ALL" || normalized === "ALLAGES" || normalized === "TV-Y" || normalized === "TV-Y7" || normalized === "TV-G") return 7;
  if (normalized === "PG" || normalized === "TV-PG") return 7;
  if (normalized === "PG-13" || normalized === "PG13" || normalized === "TEEN" || normalized === "13+" || normalized === "TV-14") return 13;
  if (normalized === "R" || normalized === "R17+" || normalized === "17+" || normalized === "MATURE" || normalized === "18+" || normalized === "TV-MA") return 17;
  if (normalized === "R18+" || normalized === "RX" || normalized === "ADULT") return 18;
  return 13;
}

function episodeTitle(anime, seasonNumber, episodeNumber) {
  const absolute = (seasonNumber - 1) * 12 + episodeNumber;
  if (episodeNumber === 1) return seasonNumber === 1 ? `${anime.arcs[0]}, Part One` : `${anime.arcs[1]}, Part One`;
  if (episodeNumber === 12) return seasonNumber === 1 ? `${anime.arcs[0]}, Part Final` : `${anime.arcs[1]}, Part Final`;
  const base = hashText(`${anime.slug}:${absolute}`) % EPISODE_WORDS.length;
  return EPISODE_WORDS[(base + absolute) % EPISODE_WORDS.length];
}

function chaptersFor(anime, seasonNumber, episodeNumber, durationSec) {
  const chapters = [];
  if (episodeNumber > 1) {
    chapters.push({ kind: "recap", title: "Previously on", startSec: 0, endSec: 24 });
    chapters.push({ kind: "intro", title: "Intro", startSec: 24, endSec: 114 });
    chapters.push({ kind: "chapter", title: "Part A", startSec: 114, endSec: 720 });
  } else {
    chapters.push({ kind: "intro", title: "Intro", startSec: 0, endSec: 90 });
    chapters.push({ kind: "chapter", title: "Part A", startSec: 90, endSec: 720 });
  }
  chapters.push({ kind: "chapter", title: seasonNumber === 1 ? anime.arcs[0] : anime.arcs[1], startSec: 720, endSec: durationSec - 60 });
  chapters.push({ kind: "credits", title: "Credits", startSec: durationSec - 60, endSec: durationSec });
  return chapters;
}

// Demo streams — same two public-domain Blender masters the web demo provider uses.
const DEMO_STREAMS = [
  { key: "sintel", title: "Sintel", url: "https://bitdash-a.akamaihd.net/content/sintel/hls/playlist.m3u8" },
  { key: "big-buck-bunny", title: "Big Buck Bunny", url: "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8" }
];

// Mirrors DemoProvider.streamForSlug: the hash of the slug picks the stream.
function streamForSlug(slug) {
  const known = DEMO_STREAMS.find((stream) => slug.includes(stream.key));
  if (known) return known;
  const picked = DEMO_STREAMS[hashText(slug) % DEMO_STREAMS.length];
  return picked;
}

// Mirror chapters/data checks against the live seed so a drift is caught here.
if (!seedIndexSource.includes("export const SEED_ANIME") && !seedIndexSource.includes("seedCatalog")) {
  throw new Error("seed/src/index.ts layout changed; review desktop/scripts/export-data.mjs");
}
if (!demoSource.includes("DEMO_STREAMS")) {
  throw new Error("packages/providers/src/demo.ts layout changed; review desktop/scripts/export-data.mjs");
}

// ── catalog ──────────────────────────────────────────────────────────────────

const SUBTITLES = [
  { id: "en", label: "English", lang: "en", src: "subs/ssa-sample-en.vtt", isDefault: true },
  { id: "es", label: "Español", lang: "es", src: "subs/ssa-sample-es.vtt", isDefault: false }
];

const genres = GENRE_NAMES.map((name, index) => ({ id: index + 1, name, slug: slugify(name) }));
const genreId = new Map(genres.map((g) => [g.name, g.id]));
const now = Date.now();
const DAY = 24 * 60 * 60 * 1000;

const anime = [];
const progress = [];
const watchlist = [];
const ratings = [];
let episodeSeq = 0;

for (const entry of SEED_ANIME) {
  const id = anime.length + 1;
  const stream = streamForSlug(entry.slug);
  const seasons = [];
  for (let seasonNumber = 1; seasonNumber <= 2; seasonNumber += 1) {
    const episodes = [];
    for (let episodeNumber = 1; episodeNumber <= 12; episodeNumber += 1) {
      episodeSeq += 1;
      const absolute = (seasonNumber - 1) * 12 + episodeNumber;
      const durationSec = 1380 + ((hashText(`${entry.slug}:${seasonNumber}:${episodeNumber}`) % 5) * 30);
      const filler = (seasonNumber === 1 && episodeNumber === 8) || (seasonNumber === 2 && (episodeNumber === 6 || episodeNumber === 10));
      const title = episodeTitle(entry, seasonNumber, episodeNumber);
      episodes.push({
        id: episodeSeq,
        animeId: id,
        season: seasonNumber,
        number: episodeNumber,
        absoluteNumber: absolute,
        title,
        blurb: EPISODE_BLURBS[(hashText(`${entry.slug}:blurb:${absolute}`) + absolute) % EPISODE_BLURBS.length],
        durationSec,
        thumb: `art/${entry.slug}/s${seasonNumber}-e${episodeNumber}.svg`,
        arc: seasonNumber === 1 ? entry.arcs[0] : entry.arcs[1],
        isFiller: filler,
        audioModes: entry.dubbed ? ["SUB", "DUB"] : ["SUB"],
        chapters: chaptersFor(entry, seasonNumber, episodeNumber, durationSec)
      });
    }
    seasons.push({
      number: seasonNumber,
      title: seasonNumber === 1 ? `${entry.arcs[0]} Arc` : `${entry.arcs[1]} Arc`,
      synopsis:
        seasonNumber === 1
          ? `${entry.arcs[0]}: the opening chapter of ${entry.title}. Twelve episodes that set the board and break it.`
          : `${entry.arcs[1]}: the stakes rise in the second season of ${entry.title}, and every alliance gets tested.`,
      episodes
    });
  }
  const episodeCount = seasons.reduce((sum, s) => sum + s.episodes.length, 0);
  anime.push({
    id,
    slug: entry.slug,
    title: entry.title,
    altTitles: entry.altTitles,
    synopsis: entry.synopsis,
    year: entry.year,
    season: entry.season,
    seasonRank: seasonRank(entry.season),
    status: entry.status,
    ratingAvg: entry.ratingAvg,
    ageRating: entry.ageRating,
    ageRank: ageRank(entry.ageRating),
    audioModes: entry.audioModes,
    dubbed: entry.dubbed,
    popularity: entry.popularity,
    studio: entry.studio,
    genres: entry.genres,
    genreIds: entry.genres.map((name) => genreId.get(name)).filter(Boolean),
    palette: entry.palette,
    arcs: entry.arcs,
    episodeCount,
    seasons,
    poster: `art/${entry.slug}/poster.svg`,
    banner: `art/${entry.slug}/banner.svg`,
    thumb: `art/${entry.slug}/thumb.svg`,
    streamKey: stream.key,
    streamTitle: stream.title,
    streamUrl: stream.url
  });
}

const bySlug = new Map(anime.map((a) => [a.slug, a]));
const findEpisode = (slug, season, number) => {
  const show = bySlug.get(slug);
  if (!show) return null;
  return show.seasons[season - 1]?.episodes[number - 1] ?? null;
};

// ── demo viewer data (mirrors seedViewerData) ────────────────────────────────

const progressSeeds = [
  { slug: "neon-skyline", season: 1, number: 1, completed: true, daysAgo: 9 },
  { slug: "neon-skyline", season: 1, number: 2, completed: true, daysAgo: 8 },
  { slug: "neon-skyline", season: 1, number: 3, positionSec: 612, daysAgo: 0 },
  { slug: "ghost-frequency", season: 1, number: 1, completed: true, daysAgo: 5 },
  { slug: "ghost-frequency", season: 1, number: 2, positionSec: 388, daysAgo: 1 },
  { slug: "blade-of-the-lantern", season: 1, number: 1, positionSec: 1240, completed: true, daysAgo: 4 },
  { slug: "blade-of-the-lantern", season: 1, number: 2, completed: true, daysAgo: 3 },
  { slug: "blade-of-the-lantern", season: 1, number: 3, positionSec: 240, daysAgo: 2 },
  { slug: "tides-of-aster", season: 2, number: 1, completed: true, daysAgo: 6 },
  { slug: "tides-of-aster", season: 2, number: 2, positionSec: 790, daysAgo: 0 },
  { slug: "pepper-and-the-dragon", season: 1, number: 1, completed: true, daysAgo: 12 },
  { slug: "pepper-and-the-dragon", season: 1, number: 2, completed: true, daysAgo: 11 },
  { slug: "the-quiet-hour", season: 1, number: 1, completed: true, daysAgo: 20 },
  { slug: "the-quiet-hour", season: 1, number: 2, positionSec: 520, daysAgo: 14 }
];
for (const seedRow of progressSeeds) {
  const show = bySlug.get(seedRow.slug);
  const episode = findEpisode(seedRow.slug, seedRow.season, seedRow.number);
  if (!show || !episode) continue;
  const positionSec = seedRow.completed ? episode.durationSec : Math.min(seedRow.positionSec, episode.durationSec - 30);
  progress.push({
    animeId: show.id,
    episodeId: episode.id,
    positionSec,
    durationSec: episode.durationSec,
    completed: Boolean(seedRow.completed),
    updatedAt: now - seedRow.daysAgo * DAY
  });
}

const watchlistSeeds = [
  { slug: "neon-skyline", status: "WATCHING", profile: "main" },
  { slug: "ghost-frequency", status: "WATCHING", profile: "main" },
  { slug: "signal-to-noise", status: "PLANNED", profile: "main" },
  { slug: "orbit-of-small-things", status: "PLANNED", profile: "main" },
  { slug: "seven-minutes-to-midnight", status: "PLANNED", profile: "main" },
  { slug: "saltwater-hearts", status: "PLANNED", profile: "main" },
  { slug: "tides-of-aster", status: "COMPLETED", profile: "main" },
  { slug: "blade-of-the-lantern", status: "WATCHING", profile: "main" },
  { slug: "the-garden-that-remembers", status: "COMPLETED", profile: "main" },
  { slug: "pepper-and-the-dragon", status: "WATCHING", profile: "kids" }
];
for (const seedRow of watchlistSeeds) {
  const show = bySlug.get(seedRow.slug);
  if (!show) continue;
  watchlist.push({ animeId: show.id, status: seedRow.status, profile: seedRow.profile });
}

for (const seedRow of [
  { slug: "neon-skyline", score: 9 },
  { slug: "blade-of-the-lantern", score: 10 },
  { slug: "ghost-frequency", score: 9 },
  { slug: "tides-of-aster", score: 8 },
  { slug: "pepper-and-the-dragon", score: 8 },
  { slug: "the-quiet-hour", score: 9 }
]) {
  const show = bySlug.get(seedRow.slug);
  if (show) ratings.push({ animeId: show.id, score: seedRow.score });
}

// ── schedule: weekly airings for AIRING titles over the next four weeks ──────

const schedule = [];
const airing = anime.filter((a) => a.status === "AIRING");
airing.forEach((show, showIndex) => {
  for (let week = 1; week <= 4; week += 1) {
    const airAt = new Date(now + week * 7 * DAY);
    airAt.setUTCHours(15 + (showIndex % 5), 0, 0, 0);
    schedule.push({
      id: show.id * 100 + week,
      animeId: show.id,
      episodeNumber: 24 + week,
      episodeTitle: episodeTitle(SEED_ANIME.find((s) => s.slug === show.slug), 3, week),
      season: 3,
      airAt: airAt.getTime()
    });
  }
});

// ── news: five original editorial cards, matching the web news page ──────────

const news = [
  {
    slug: "neon-skyline-renewed",
    title: "Neon Skyline renewed for a third season",
    date: "2026-12-12",
    tag: "Announcement",
    excerpt: "The Glass Courier arc continues. Season 3 enters production with the same writing room and twelve new episodes.",
    body: "SSA Originals has confirmed that Neon Skyline will return for a third season. The story picks up in the aftermath of The Human Parcel, with the courier network rebuilding under a new charter and a package nobody wants to sign for. Twelve episodes are planned, with the first table read already done.",
    art: "art/neon-skyline/banner.svg"
  },
  {
    slug: "moonlit-synthwave-soundtrack",
    title: "Moonlit Synthwave soundtrack hits every streaming service",
    date: "2026-12-08",
    tag: "Music",
    excerpt: "The complete score, including the four bonus tracks from the finale, is out now.",
    body: "The full score for Moonlit Synthwave is available everywhere. It includes the original sixteen cues plus four bonus tracks written for the finale: cassette-only in the show, streaming everywhere else.",
    art: "art/moonlit-synthwave/banner.svg"
  },
  {
    slug: "starlight-delivery-simulcast",
    title: "Starlight Delivery joins the weekly simulcast line-up",
    date: "2026-12-04",
    tag: "Simulcast",
    excerpt: "New episodes land every week alongside the Japanese broadcast, subtitled within the hour.",
    body: "Starlight Delivery is now part of the weekly simulcast block. Each episode goes live on the same day as the broadcast, with subtitles timed and checked before release. Existing episodes remain free to watch.",
    art: "art/starlight-delivery/banner.svg"
  },
  {
    slug: "pepper-and-the-dragon-dub",
    title: "Pepper and the Dragon English dub is here",
    date: "2026-11-28",
    tag: "Dub",
    excerpt: "All 24 episodes now stream in English. Switch tracks any time from the player.",
    body: "The English dub for Pepper and the Dragon is complete. Both seasons are available right now — pick DUB in the player, or set it once and SSA remembers your choice for every episode you open next.",
    art: "art/pepper-and-the-dragon/banner.svg"
  },
  {
    slug: "blade-of-the-lantern-behind-the-scenes",
    title: "Behind the lantern: how Blade of the Lantern found its look",
    date: "2026-11-20",
    tag: "Feature",
    excerpt: "The art team on silhouettes, ember light, and keeping a fight readable in the dark.",
    body: "The fights in Blade of the Lantern happen in near darkness, lit mostly by lanterns and sparks. The art team walks through how they kept every exchange readable and why the lantern is never allowed to be a background prop.",
    art: "art/blade-of-the-lantern/banner.svg"
  }
];

// ── users / profiles / flags ─────────────────────────────────────────────────

const demoUser = SEED_USERS.find((u) => u.role === "USER") ?? SEED_USERS[0];
const profiles = demoUser.profiles.map((profile, index) => ({
  id: index === 0 ? "rin" : `p-${slugify(profile.name)}`,
  name: profile.name,
  avatar: `avatars/${profile.avatar}.svg`,
  isKids: Boolean(profile.isKids),
  maxAgeRating: profile.maxAgeRating ?? null,
  pin: profile.isKids ? "1234" : null
}));

const catalog = {
  generatedAt: new Date().toISOString(),
  app: { name: "SSA", tagline: "Free anime. Zero ads. No paywall.", version: "1.0.0" },
  user: { email: demoUser.email, displayName: demoUser.displayName, role: demoUser.role },
  profiles,
  genres,
  anime,
  subtitles: SUBTITLES,
  streams: DEMO_STREAMS,
  schedule,
  news,
  seed: { progress, watchlist, ratings },
  flags: SEED_FLAGS
};

const outDir = join(here, "..", "ui");
mkdirSync(outDir, { recursive: true });
const outFile = join(outDir, "catalog.js");
const banner = "// Generated by desktop/scripts/export-data.mjs from seed/src/data.ts — do not edit by hand.\n// Regenerate with: node --experimental-strip-types desktop/scripts/export-data.mjs\n";
writeFileSync(outFile, `${banner}window.SSA_CATALOG = ${JSON.stringify(catalog)};\n`, "utf8");

const bytes = readFileSync(outFile).length;
console.log(`[desktop] catalog.js: ${anime.length} titles, ${episodeSeq} episodes, ${genres.length} genres, ${schedule.length} schedule rows, ${profiles.length} profiles (${(bytes / 1024).toFixed(0)} KB)`);
console.log(`[desktop] streams: ${DEMO_STREAMS.map((s) => `${s.key}=${anime.filter((a) => a.streamKey === s.key).length}`).join(", ")}`);
