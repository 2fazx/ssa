// SSA database seeder.
// Usage (from repo root, Postgres up): pnpm seed
// Idempotent: re-running updates seeded rows in place and leaves user-created rows alone.

import { randomInt } from "node:crypto";
import { Prisma, PrismaClient } from "@prisma/client";
import { demoRef, PROVIDER_SEEDS, streamForSlug } from "@ssa/providers";
import type { MeiliHit } from "@ssa/shared";
import argon2 from "argon2";
import { GENRE_NAMES, SEED_ANIME, SEED_FLAGS, seedUserSpecs, type SeedAnime } from "./data";
import { ageRank, syncSearchIndex } from "./meili";

const prisma = new PrismaClient();

const SEED_USERS = seedUserSpecs();

/** Random per-run kids PIN unless SEED_KIDS_PIN is provided; never a fixed default. */
// Compose passes an unset optional variable as an empty string, so treat blank as absent.
const SEED_KIDS_PIN = process.env.SEED_KIDS_PIN?.trim() || String(randomInt(100000, 1000000));
if (!/^\d{4,8}$/.test(SEED_KIDS_PIN)) throw new Error("[seed] SEED_KIDS_PIN must be 4 to 8 digits");

const DATABASE_URL = process.env.DATABASE_URL ?? "postgresql://ssa:ssa@localhost:5432/ssa";
const MEILI_URL = process.env.MEILI_URL ?? "http://localhost:7700";
const MEILI_MASTER_KEY = process.env.MEILI_MASTER_KEY ?? "ssa-meili-dev-key";
const MEILI_INDEX = process.env.MEILI_INDEX ?? "anime";

if (process.env.NODE_ENV === "production") {
  if (!process.env.DATABASE_URL || /:ssa@|@localhost[:/]/.test(process.env.DATABASE_URL)) {
    throw new Error("[seed] DATABASE_URL must be set to a production database without default credentials");
  }
  if (!process.env.MEILI_MASTER_KEY || process.env.MEILI_MASTER_KEY === "ssa-meili-dev-key") {
    throw new Error("[seed] MEILI_MASTER_KEY must be set to the production search key");
  }
}

if (!process.env.DATABASE_URL) {
  console.log(`[seed] DATABASE_URL not set in environment; using ${DATABASE_URL.replace(/:[^:@/]+@/, ":***@")}`);
}

const ARGON_OPTIONS = { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

const SUBTITLE_TRACKS = [
  { label: "English", lang: "en", src: "/demo-subs/ssa-sample-en.vtt", isDefault: true, kind: "subtitles" },
  { label: "Español", lang: "es", src: "/demo-subs/ssa-sample-es.vtt", isDefault: false, kind: "subtitles" }
];

const EPISODE_WORDS = [
  "First Light",
  "The Long Way Down",
  "Paper Lanterns",
  "Static and Rain",
  "Late Reply",
  "The Quiet Door",
  "Second Signal",
  "Small Debts",
  "Open Water",
  "The Wrong Map",
  "A Borrowed Name",
  "Halfway Home",
  "Borrowed Time",
  "Threads",
  "The Hard Reset",
  "Silver Hour",
  "Everything Louder",
  "The Turn",
  "Cold Open",
  "Unsent Letter",
  "Glass Hour",
  "Afterimage",
  "The Last Ordinary Day",
  "Into the Dark"
];

const EPISODE_BLURBS = [
  "A lead turns into a warning, and the crew has to move before the trail goes cold.",
  "An old promise resurfaces and forces a choice nobody wants to make.",
  "The plan works until the one detail everyone overlooked arrives early.",
  "A quiet conversation reveals more than any of the shouting did.",
  "With the window closing, the team splits up to cover more ground.",
  "The past returns with a receipt, and someone has to pay it."
];

function hashText(text: string): number {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function episodeTitle(anime: SeedAnime, seasonNumber: number, episodeNumber: number): string {
  const absolute = (seasonNumber - 1) * 12 + episodeNumber;
  if (episodeNumber === 1) return seasonNumber === 1 ? `${anime.arcs[0]}, Part One` : `${anime.arcs[1]}, Part One`;
  if (episodeNumber === 12) return seasonNumber === 1 ? `${anime.arcs[0]}, Part Final` : `${anime.arcs[1]}, Part Final`;
  const base = hashText(`${anime.slug}:${absolute}`) % EPISODE_WORDS.length;
  return EPISODE_WORDS[(base + absolute) % EPISODE_WORDS.length]!;
}

function seasonStartDate(year: number, season: SeedAnime["season"]): Date {
  const monthDay: Record<SeedAnime["season"], [number, number]> = {
    WINTER: [0, 5],
    SPRING: [3, 5],
    SUMMER: [6, 5],
    FALL: [9, 5]
  };
  const [month, day] = monthDay[season];
  return new Date(Date.UTC(year, month, day, 15, 0, 0));
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

interface SeedChapter {
  kind: "intro" | "recap" | "credits" | "chapter";
  title: string;
  startSec: number;
  endSec: number;
}

function chaptersFor(anime: SeedAnime, seasonNumber: number, episodeNumber: number, durationSec: number): SeedChapter[] {
  const chapters: SeedChapter[] = [];
  if (episodeNumber > 1) {
    chapters.push({ kind: "recap", title: "Previously on", startSec: 0, endSec: 24 });
    chapters.push({ kind: "intro", title: "Intro", startSec: 24, endSec: 114 });
    chapters.push({ kind: "chapter", title: "Part A", startSec: 114, endSec: 720 });
  } else {
    chapters.push({ kind: "intro", title: "Intro", startSec: 0, endSec: 90 });
    chapters.push({ kind: "chapter", title: "Part A", startSec: 90, endSec: 720 });
  }
  chapters.push({
    kind: "chapter",
    title: seasonNumber === 1 ? anime.arcs[0] : anime.arcs[1],
    startSec: 720,
    endSec: durationSec - 60
  });
  chapters.push({ kind: "credits", title: "Credits", startSec: durationSec - 60, endSec: durationSec });
  return chapters;
}

function seasonTitle(anime: SeedAnime, seasonNumber: number): string {
  return seasonNumber === 1 ? `${anime.arcs[0]} Arc` : `${anime.arcs[1]} Arc`;
}

function seasonSynopsis(anime: SeedAnime, seasonNumber: number): string {
  return seasonNumber === 1
    ? `${anime.arcs[0]}: the opening chapter of ${anime.title}. Twelve episodes that set the board and break it.`
    : `${anime.arcs[1]}: the stakes rise in the second season of ${anime.title}, and every alliance gets tested.`;
}

async function seedProviders(): Promise<void> {
  for (const provider of PROVIDER_SEEDS) {
    await prisma.providerSource.upsert({
      where: { id: provider.id },
      update: { label: provider.label ?? provider.id, kind: provider.kind, config: (provider.config ?? {}) as Prisma.InputJsonValue },
      create: {
        id: provider.id,
        label: provider.label ?? provider.id,
        kind: provider.kind,
        enabled: true,
        external: false,
        config: (provider.config ?? {}) as Prisma.InputJsonValue,
        healthy: true,
        lastCheckedAt: new Date()
      }
    });
  }
  const external = await prisma.providerSource.findUnique({ where: { id: "external-embed" } });
  if (!external) {
    await prisma.providerSource.create({
      data: {
        id: "external-embed",
        label: "External embed (disabled)",
        kind: "EXTERNAL",
        enabled: false,
        external: true,
        healthy: false,
        config: { embedTemplate: "https://example.invalid/embed/{episode}" }
      }
    });
  }
  console.log(`[seed] Providers ready (${PROVIDER_SEEDS.length + 1}).`);
}

async function seedFlags(): Promise<void> {
  for (const flag of SEED_FLAGS) {
    await prisma.featureFlag.upsert({
      where: { key: flag.key },
      update: { description: flag.description },
      create: { key: flag.key, enabled: flag.enabled, description: flag.description }
    });
  }
  console.log(`[seed] Feature flags ready (${SEED_FLAGS.length}).`);
}

interface SeededAnime {
  id: number;
  slug: string;
  title: string;
  anime: SeedAnime;
  episodeIds: { season: number; number: number; id: number; durationSec: number; title: string }[];
}

async function seedCatalog(): Promise<SeededAnime[]> {
  for (const name of GENRE_NAMES) {
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    await prisma.genre.upsert({ where: { name }, update: { slug }, create: { name, slug } });
  }
  const genreRows = await prisma.genre.findMany();
  const genreByName = new Map(genreRows.map((genre) => [genre.name, genre.id]));

  const studioNames = Array.from(new Set(SEED_ANIME.map((anime) => anime.studio)));
  for (const name of studioNames) {
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    await prisma.studio.upsert({ where: { name }, update: { slug }, create: { name, slug } });
  }
  const studioRows = await prisma.studio.findMany();
  const studioByName = new Map(studioRows.map((studio) => [studio.name, studio.id]));

  const results: SeededAnime[] = [];
  let animeIndex = 0;

  for (const anime of SEED_ANIME) {
    animeIndex += 1;
    const base = `/demo-art/${anime.slug}`;
    const data = {
      title: anime.title,
      altTitlesJson: anime.altTitles,
      synopsis: anime.synopsis,
      poster: `${base}/poster.svg`,
      banner: `${base}/banner.svg`,
      year: anime.year,
      season: anime.season,
      status: anime.status,
      ratingAvg: anime.ratingAvg,
      ageRating: anime.ageRating,
      episodeCount: 24,
      popularity: anime.popularity,
      audioModes: anime.audioModes,
      studioId: studioByName.get(anime.studio) ?? null
    };
    const row = await prisma.anime.upsert({
      where: { slug: anime.slug },
      update: data,
      create: { slug: anime.slug, ...data }
    });

    for (const genreName of anime.genres) {
      const genreId = genreByName.get(genreName);
      if (!genreId) continue;
      await prisma.animeGenre.upsert({
        where: { animeId_genreId: { animeId: row.id, genreId } },
        update: {},
        create: { animeId: row.id, genreId }
      });
    }

    const episodeIds: SeededAnime["episodeIds"] = [];
    const stream = streamForSlug(anime.slug);

    for (let seasonNumber = 1; seasonNumber <= 2; seasonNumber += 1) {
      const season = await prisma.season.upsert({
        where: { animeId_number: { animeId: row.id, number: seasonNumber } },
        update: { title: seasonTitle(anime, seasonNumber), synopsis: seasonSynopsis(anime, seasonNumber) },
        create: {
          animeId: row.id,
          number: seasonNumber,
          title: seasonTitle(anime, seasonNumber),
          synopsis: seasonSynopsis(anime, seasonNumber)
        }
      });
      const arc = seasonNumber === 1 ? anime.arcs[0] : anime.arcs[1];
      const start = seasonStartDate(seasonNumber === 1 ? anime.year : anime.year + 1, anime.season);

      for (let episodeNumber = 1; episodeNumber <= 12; episodeNumber += 1) {
        const title = episodeTitle(anime, seasonNumber, episodeNumber);
        const durationSec = 1380 + ((hashText(`${anime.slug}:${seasonNumber}:${episodeNumber}`) % 5) * 30);
        const filler =
          (seasonNumber === 1 && episodeNumber === 8) || (seasonNumber === 2 && (episodeNumber === 6 || episodeNumber === 10));
        const synopsis = `${EPISODE_BLURBS[(animeIndex + episodeNumber) % EPISODE_BLURBS.length]} (${arc}, episode ${episodeNumber}.)`;
        const airDate = addDays(start, (episodeNumber - 1) * 7 + (seasonNumber === 2 ? 364 : 0));
        const chapters = chaptersFor(anime, seasonNumber, episodeNumber, durationSec);
        const thumb = `${base}/s${seasonNumber}-e${episodeNumber}.svg`;

        const episodeData = {
          animeId: row.id,
          title,
          synopsis,
          durationSec,
          thumb,
          airDate,
          chaptersJson: chapters as unknown as Prisma.InputJsonValue,
          arc,
          isFiller: filler,
          audioMode: "SUB" as const
        };
        const episode = await prisma.episode.upsert({
          where: { seasonId_number: { seasonId: season.id, number: episodeNumber } },
          update: episodeData,
          create: { seasonId: season.id, number: episodeNumber, ...episodeData }
        });

        await prisma.streamVariant.deleteMany({ where: { episodeId: episode.id } });
        const hlsPath = demoRef(anime.slug, seasonNumber, episodeNumber, stream.key);
        await prisma.streamVariant.create({
          data: {
            episodeId: episode.id,
            quality: "auto",
            bandwidth: 0,
            hlsPath,
            providerId: "demo",
            audioMode: "SUB",
            status: "READY"
          }
        });
        if (anime.dubbed) {
          await prisma.streamVariant.create({
            data: {
              episodeId: episode.id,
              quality: "auto",
              bandwidth: 0,
              hlsPath,
              providerId: "demo",
              audioMode: "DUB",
              status: "READY"
            }
          });
        }

        await prisma.subtitle.deleteMany({ where: { episodeId: episode.id } });
        await prisma.subtitle.createMany({
          data: SUBTITLE_TRACKS.map((track) => ({ ...track, episodeId: episode.id }))
        });

        await prisma.chapter.deleteMany({ where: { episodeId: episode.id } });
        await prisma.chapter.createMany({
          data: chapters.map((chapter) => ({ ...chapter, episodeId: episode.id }))
        });

        episodeIds.push({ season: seasonNumber, number: episodeNumber, id: episode.id, durationSec, title });
      }
    }

    results.push({ id: row.id, slug: row.slug, title: row.title, anime, episodeIds });
  }

  console.log(`[seed] Catalog ready: ${results.length} titles, ${results.length * 24} episodes (SUB variants${results.filter((entry) => entry.anime.dubbed).length * 24} DUB variants).`);
  return results;
}

async function seedSchedule(catalog: SeededAnime[]): Promise<void> {
  const now = new Date();
  const airing = catalog.filter((entry) => entry.anime.status === "AIRING");
  let created = 0;
  for (const entry of airing) {
    for (let week = 1; week <= 4; week += 1) {
      const episodeNumber = 24 + week;
      const airAt = new Date(now.getTime() + week * 7 * 24 * 60 * 60 * 1000);
      airAt.setUTCHours(15, 0, 0, 0);
      const title = episodeTitle(entry.anime, 3, episodeNumber - 12);
      await prisma.scheduleEntry.upsert({
        where: { animeId_episodeNumber: { animeId: entry.id, episodeNumber } },
        update: { airAt, title },
        create: { animeId: entry.id, episodeNumber, title, airAt }
      });
      created += 1;
    }
  }
  console.log(`[seed] Schedule ready: ${created} upcoming entries for ${airing.length} airing titles.`);
}

interface SeedUserResult {
  userId: string;
  profileIds: { name: string; id: string; isKids: boolean }[];
}

async function seedUsers(): Promise<Map<string, SeedUserResult>> {
  const out = new Map<string, SeedUserResult>();
  for (const spec of SEED_USERS) {
    const passwordHash = await argon2.hash(spec.password, ARGON_OPTIONS);
    const user = await prisma.user.upsert({
      where: { email: spec.email },
      update: { passwordHash, displayName: spec.displayName, role: spec.role },
      create: {
        email: spec.email,
        passwordHash,
        displayName: spec.displayName,
        role: spec.role,
        termsAcceptedAt: new Date(),
        termsVersion: "2026-12-16"
      }
    });
    const profiles: SeedUserResult["profileIds"] = [];
    for (const profileSpec of spec.profiles) {
      const existing = await prisma.profile.findFirst({ where: { userId: user.id, name: profileSpec.name } });
      const kidsPinHash = profileSpec.isKids ? await argon2.hash(SEED_KIDS_PIN, ARGON_OPTIONS) : null;
      const profile = existing
        ? await prisma.profile.update({
            where: { id: existing.id },
            data: {
              avatar: profileSpec.avatar,
              isKids: Boolean(profileSpec.isKids),
              maxAgeRating: profileSpec.maxAgeRating ?? null,
              kidsPinHash
            }
          })
        : await prisma.profile.create({
            data: {
              userId: user.id,
              name: profileSpec.name,
              avatar: profileSpec.avatar,
              isKids: Boolean(profileSpec.isKids),
              maxAgeRating: profileSpec.maxAgeRating ?? null,
              kidsPinHash
            }
          });
      profiles.push({ name: profile.name, id: profile.id, isKids: profile.isKids });
    }
    out.set(spec.email, { userId: user.id, profileIds: profiles });
  }
  console.log(`[seed] Users ready: ${[...out.keys()].join(", ")}`);
  console.log(`[seed] Kids profile PIN: ${SEED_KIDS_PIN} — change it after first sign-in.`);
  return out;
}

async function seedViewerData(catalog: SeededAnime[], users: Map<string, SeedUserResult>): Promise<void> {
  const demoSpec = SEED_USERS.find((spec) => spec.role === "USER")!;
  const demo = users.get(demoSpec.email);
  if (!demo) return;
  const mainProfile = demo.profileIds.find((profile) => !profile.isKids) ?? demo.profileIds[0];
  const kidsProfile = demo.profileIds.find((profile) => profile.isKids);
  if (!mainProfile) return;

  const bySlug = new Map(catalog.map((entry) => [entry.slug, entry]));
  const findEpisode = (slug: string, season: number, number: number) =>
    bySlug.get(slug)?.episodeIds.find((episode) => episode.season === season && episode.number === number);

  const progressSeeds: { slug: string; season: number; number: number; positionSec: number; completed: boolean; daysAgo: number }[] = [
    { slug: "neon-skyline", season: 1, number: 1, positionSec: 1440, completed: true, daysAgo: 9 },
    { slug: "neon-skyline", season: 1, number: 2, positionSec: 1440, completed: true, daysAgo: 8 },
    { slug: "neon-skyline", season: 1, number: 3, positionSec: 612, completed: false, daysAgo: 0 },
    { slug: "ghost-frequency", season: 1, number: 1, positionSec: 1440, completed: true, daysAgo: 5 },
    { slug: "ghost-frequency", season: 1, number: 2, positionSec: 388, completed: false, daysAgo: 1 },
    { slug: "blade-of-the-lantern", season: 1, number: 1, positionSec: 1240, completed: true, daysAgo: 4 },
    { slug: "blade-of-the-lantern", season: 1, number: 2, positionSec: 1440, completed: true, daysAgo: 3 },
    { slug: "blade-of-the-lantern", season: 1, number: 3, positionSec: 240, completed: false, daysAgo: 2 },
    { slug: "tides-of-aster", season: 2, number: 1, positionSec: 1440, completed: true, daysAgo: 6 },
    { slug: "tides-of-aster", season: 2, number: 2, positionSec: 790, completed: false, daysAgo: 0 },
    { slug: "pepper-and-the-dragon", season: 1, number: 1, positionSec: 1440, completed: true, daysAgo: 12 },
    { slug: "pepper-and-the-dragon", season: 1, number: 2, positionSec: 1440, completed: true, daysAgo: 11 },
    { slug: "the-quiet-hour", season: 1, number: 1, positionSec: 1440, completed: true, daysAgo: 20 },
    { slug: "the-quiet-hour", season: 1, number: 2, positionSec: 520, completed: false, daysAgo: 14 }
  ];

  for (const seed of progressSeeds) {
    const entry = bySlug.get(seed.slug);
    const episode = findEpisode(seed.slug, seed.season, seed.number);
    if (!entry || !episode) continue;
    const updatedAt = new Date(Date.now() - seed.daysAgo * 24 * 60 * 60 * 1000);
    const positionSec = seed.completed ? episode.durationSec : Math.min(seed.positionSec, episode.durationSec - 30);
    await prisma.watchProgress.upsert({
      where: { profileId_episodeId: { profileId: mainProfile.id, episodeId: episode.id } },
      update: { positionSec, durationSec: episode.durationSec, completed: seed.completed, updatedAt },
      create: {
        profileId: mainProfile.id,
        episodeId: episode.id,
        animeId: entry.id,
        positionSec,
        durationSec: episode.durationSec,
        completed: seed.completed,
        updatedAt
      }
    });
  }

  const watchlistSeeds: { slug: string; status: "WATCHING" | "PLANNED" | "COMPLETED" | "ON_HOLD" | "DROPPED"; profile: "main" | "kids" }[] = [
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
  for (const seed of watchlistSeeds) {
    const entry = bySlug.get(seed.slug);
    const profileId = seed.profile === "kids" ? kidsProfile?.id : mainProfile.id;
    if (!entry || !profileId) continue;
    await prisma.watchlistItem.upsert({
      where: { profileId_animeId: { profileId, animeId: entry.id } },
      update: { status: seed.status },
      create: { profileId, animeId: entry.id, status: seed.status }
    });
  }

  const ratingSeeds: { slug: string; score: number }[] = [
    { slug: "neon-skyline", score: 9 },
    { slug: "blade-of-the-lantern", score: 10 },
    { slug: "ghost-frequency", score: 9 },
    { slug: "tides-of-aster", score: 8 },
    { slug: "pepper-and-the-dragon", score: 8 },
    { slug: "the-quiet-hour", score: 9 }
  ];
  for (const seed of ratingSeeds) {
    const entry = bySlug.get(seed.slug);
    if (!entry) continue;
    await prisma.rating.upsert({
      where: { profileId_animeId: { profileId: mainProfile.id, animeId: entry.id } },
      update: { score: seed.score },
      create: { profileId: mainProfile.id, userId: demo.userId, animeId: entry.id, score: seed.score }
    });
  }

  const commentSeeds: { slug: string; body: string; profile: "main" | "kids"; daysAgo: number }[] = [
    {
      slug: "neon-skyline",
      body: "The rooftop chase in episode 3 is the cleanest action direction this season. The dub cast is locked in too.",
      profile: "main",
      daysAgo: 2
    },
    {
      slug: "neon-skyline",
      body: "Watched the first two episodes dubbed and then rewatched subbed. Both tracks land.",
      profile: "main",
      daysAgo: 1
    },
    {
      slug: "blade-of-the-lantern",
      body: "That lantern sword reveal was worth the wait. Episode 3 has been on my mind all week.",
      profile: "main",
      daysAgo: 3
    },
    {
      slug: "ghost-frequency",
      body: "The sound design on the radio static is doing half the scaring. Headphones recommended.",
      profile: "main",
      daysAgo: 1
    },
    {
      slug: "pepper-and-the-dragon",
      body: "My kid picked this one and now it is all we watch on Saturday mornings.",
      profile: "kids",
      daysAgo: 4
    }
  ];
  for (const seed of commentSeeds) {
    const entry = bySlug.get(seed.slug);
    const profileId = seed.profile === "kids" ? kidsProfile?.id : mainProfile.id;
    if (!entry || !profileId) continue;
    const existing = await prisma.comment.findFirst({ where: { animeId: entry.id, profileId, body: seed.body } });
    if (existing) continue;
    await prisma.comment.create({
      data: {
        animeId: entry.id,
        profileId,
        userId: demo.userId,
        body: seed.body,
        createdAt: new Date(Date.now() - seed.daysAgo * 24 * 60 * 60 * 1000)
      }
    });
  }

  const existingNotifications = await prisma.notification.count({ where: { userId: demo.userId } });
  if (existingNotifications === 0) {
    await prisma.notification.createMany({
      data: [
        {
          userId: demo.userId,
          type: "episode",
          title: "Neon Skyline S1 E4 is live",
          body: "The next episode is ready to stream in sub and dub.",
          href: "/series/neon-skyline"
        },
        {
          userId: demo.userId,
          type: "schedule",
          title: "Blade of the Lantern airs this week",
          body: "Set a reminder from the schedule page so you do not miss it.",
          href: "/schedule"
        },
        {
          userId: demo.userId,
          type: "system",
          title: "Welcome to SSA",
          body: "24 Originals, two seasons each, no ads and no paywall.",
          href: "/browse"
        }
      ]
    });
  }

  // Seed a small operator trail so the audit page is not empty on first boot.
  const adminSpec = SEED_USERS.find((spec) => spec.role === "ADMIN")!;
  const admin = users.get(adminSpec.email);
  if (admin) {
    const existingAudit = await prisma.auditLog.count({ where: { userId: admin.userId } });
    if (existingAudit === 0) {
      await prisma.auditLog.createMany({
        data: [
          { userId: admin.userId, action: "seed.run", entity: "system", meta: { anime: catalog.length, users: SEED_USERS.length } },
          { userId: admin.userId, action: "provider.check", entity: "provider", entityId: "demo", meta: { healthy: true } },
          { userId: admin.userId, action: "flag.update", entity: "feature_flag", entityId: "watch_party", meta: { enabled: true } }
        ]
      });
    }
  }
  console.log(`[seed] Demo viewer data ready (${progressSeeds.length} progress rows, ${watchlistSeeds.length} watchlist items).`);
}

function meiliDocuments(catalog: SeededAnime[]): MeiliHit[] {
  const seasonRank: Record<string, number> = { WINTER: 1, SPRING: 2, SUMMER: 3, FALL: 4 };
  return catalog.map((entry) => ({
    id: entry.id,
    slug: entry.slug,
    title: entry.title,
    altTitles: entry.anime.altTitles,
    poster: `/demo-art/${entry.slug}/poster.svg`,
    banner: `/demo-art/${entry.slug}/banner.svg`,
    year: entry.anime.year,
    season: entry.anime.season,
    status: entry.anime.status,
    ratingAvg: entry.anime.ratingAvg,
    ageRating: entry.anime.ageRating,
    ageRatingRank: ageRank(entry.anime.ageRating),
    episodeCount: 24,
    audioModes: entry.anime.audioModes,
    genres: entry.anime.genres,
    popularity: entry.anime.popularity,
    studio: entry.anime.studio,
    seasonRank: seasonRank[entry.anime.season] ?? 0
  }));
}

async function main(): Promise<void> {
  const started = Date.now();
  console.log("[seed] SSA seed starting…");
  await seedProviders();
  await seedFlags();
  const catalog = await seedCatalog();
  await seedSchedule(catalog);
  const users = await seedUsers();
  await seedViewerData(catalog, users);
  await syncSearchIndex({ url: MEILI_URL, apiKey: MEILI_MASTER_KEY, indexName: MEILI_INDEX }, meiliDocuments(catalog));
  console.log(`[seed] Done in ${((Date.now() - started) / 1000).toFixed(1)}s.`);
  console.log("[seed] Accounts were created from SEED_ADMIN_EMAIL/SEED_DEMO_EMAIL and their SEED_*_PASSWORD values.");
}

main()
  .catch((error) => {
    console.error("[seed] Failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
