import { z } from "zod";

export const emailSchema = z.string().trim().toLowerCase().email().max(254);
export const passwordSchema = z
  .string()
  .min(8)
  .max(128)
  .refine((value) => /[a-zA-Z]/.test(value) && /\d/.test(value), {
    message: "Password must include at least one letter and one number"
  });

export const TERMS_VERSION = "2026-12-16";

export const signupSchema = z
  .object({
    email: emailSchema,
    password: passwordSchema,
    displayName: z.string().trim().min(1).max(40),
    acceptTerms: z.literal(true, {
      error: "You must accept the Terms of Service to create an account"
    })
  })
  .strict();

export const loginSchema = z
  .object({
    email: emailSchema,
    password: z.string().min(1).max(128)
  })
  .strict();

/** OAuth redirect URI is derived server-side from OAUTH_REDIRECT_BASE. */
export const oauthSchema = z
  .object({
    provider: z.enum(["google", "discord"]),
    code: z.string().min(1).max(2048),
    acceptTerms: z.literal(true, {
      error: "You must accept the Terms of Service to continue"
    })
  })
  .strict();

export const passwordResetRequestSchema = z.object({ email: emailSchema }).strict();

export const passwordResetConfirmSchema = z
  .object({
    token: z.string().min(32).max(256),
    password: passwordSchema
  })
  .strict();

const playbackSettingsSchema = z
  .object({
    autoplay: z.boolean().optional(),
    skipIntro: z.boolean().optional(),
    subtitleLang: z.string().trim().max(16).regex(/^[a-zA-Z0-9-]+$/).nullable().optional(),
    subtitleSize: z.enum(["S", "M", "L"]).optional(),
    subtitleColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    subtitleBackground: z.number().min(0).max(1).optional(),
    subtitleEdge: z.enum(["none", "outline", "shadow"]).optional(),
    qualityCap: z.enum(["auto", "1080p", "720p", "480p", "360p"]).optional(),
    volume: z.number().min(0).max(1).optional(),
    muted: z.boolean().optional()
  })
  .strict();

const notificationSettingsSchema = z
  .object({
    newEpisodes: z.boolean().optional(),
    reminders: z.boolean().optional(),
    watchParty: z.boolean().optional()
  })
  .strict();

export const userSettingsSchema = z
  .object({
    playback: playbackSettingsSchema.optional(),
    notifications: notificationSettingsSchema.optional()
  })
  .strict();

export const updateMeSchema = z
  .object({
    displayName: z.string().trim().min(1).max(40).optional(),
    theme: z.enum(["dark", "light"]).optional(),
    settings: userSettingsSchema.optional()
  })
  .strict();

export const deleteMeSchema = z.object({
  password: z.string().min(1).max(128)
});

export const avatarIds = [
  "avatar-1", "avatar-2", "avatar-3", "avatar-4", "avatar-5",
  "avatar-6", "avatar-7", "avatar-8", "avatar-9", "avatar-10"
] as const;

export const profileCreateSchema = z.object({
  name: z.string().trim().min(1).max(24),
  avatar: z.enum(avatarIds).default("avatar-1"),
  isKids: z.boolean().default(false),
  kidsPin: z.string().regex(/^\d{4,8}$/).optional(),
  maxAgeRating: z.number().int().min(0).max(21).nullable().optional()
});

export const profileUpdateSchema = profileCreateSchema.partial().extend({
  kidsPin: z.union([z.string().regex(/^\d{4,8}$/), z.null()]).optional()
});

export const verifyPinSchema = z.object({
  pin: z.string().regex(/^\d{4,8}$/)
});

export const progressSchema = z.object({
  profileId: z.string().min(1),
  episodeId: z.number().int().positive(),
  positionSec: z.number().min(0).max(60 * 60 * 24),
  durationSec: z.number().min(0).max(60 * 60 * 24),
  force: z.boolean().optional(),
  completed: z.boolean().optional()
});

export const watchStatusSchema = z.enum(["WATCHING", "PLANNED", "COMPLETED", "ON_HOLD", "DROPPED"]);

export const watchlistAddSchema = z.object({
  profileId: z.string().min(1),
  animeId: z.number().int().positive(),
  status: watchStatusSchema.default("WATCHING")
});

export const watchlistUpdateSchema = z.object({
  status: watchStatusSchema
});

export const ratingSchema = z.object({
  profileId: z.string().min(1),
  animeId: z.number().int().positive(),
  score: z.number().int().min(1).max(10)
});

export const commentSchema = z.object({
  profileId: z.string().min(1),
  animeId: z.number().int().positive(),
  body: z.string().trim().min(1).max(2000)
});

export const reminderSchema = z.object({
  profileId: z.string().min(1),
  scheduleEntryId: z.number().int().positive()
});

export const pushSubscribeSchema = z
  .object({
    endpoint: z
      .string()
      .url()
      .max(1024)
      .refine((value) => value.startsWith("https://"), { message: "Push endpoints must use https" }),
    keys: z
      .object({
        p256dh: z.string().min(1).max(512),
        auth: z.string().min(1).max(512)
      })
      .strict()
  })
  .strict();

export const partyCreateSchema = z.object({
  animeId: z.number().int().positive(),
  episodeId: z.number().int().positive().nullable().optional(),
  profileId: z.string().min(1)
});

export const partyJoinSchema = z.object({
  code: z.string().trim().min(4).max(8).transform((value) => value.toUpperCase()),
  profileId: z.string().min(1)
});

export const anilistImportSchema = z.object({
  profileId: z.string().min(1),
  username: z.string().trim().min(1).max(60).optional(),
  token: z.string().min(1).max(2048).optional()
}).refine((value) => Boolean(value.username || value.token), {
  message: "Provide an AniList username or access token"
});

export const malImportSchema = z.object({
  profileId: z.string().min(1),
  xml: z.string().min(10).max(5_000_000)
});

export const sortKeys = ["popular", "newest", "rating", "az"] as const;
export const seasonNames = ["WINTER", "SPRING", "SUMMER", "FALL"] as const;
export const airingStatuses = ["AIRING", "FINISHED", "UPCOMING"] as const;

const csv = z
  .union([z.string(), z.array(z.string())])
  .optional()
  .transform((value) => {
    if (!value) return [] as string[];
    const list = Array.isArray(value) ? value : value.split(",");
    return list.map((entry) => entry.trim()).filter(Boolean);
  });

export const animeQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  genres: csv,
  season: z.enum(seasonNames).optional(),
  year: z.coerce.number().int().min(1917).max(2100).optional(),
  studio: z.string().trim().min(1).max(60).optional(),
  status: z.enum(airingStatuses).optional(),
  audio: z.enum(["SUB", "DUB"]).optional(),
  sort: z.enum(sortKeys).default("popular"),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  perPage: z.coerce.number().int().min(1).max(50).default(24)
});

export type AnimeQueryInput = z.input<typeof animeQuerySchema>;
export type AnimeQuery = z.output<typeof animeQuerySchema>;

export const streamQuerySchema = z.object({
  profileId: z.string().min(1).optional(),
  audio: z.enum(["SUB", "DUB"]).optional(),
  quality: z.string().max(12).optional()
});

export const chapterInputSchema = z
  .object({
    kind: z.enum(["intro", "recap", "credits", "chapter"]),
    title: z.string().trim().min(1).max(80),
    startSec: z.number().int().min(0).max(86400),
    endSec: z.number().int().min(0).max(86400).nullable().optional()
  })
  .refine((value) => value.endSec == null || value.endSec >= value.startSec, {
    message: "Chapter endSec must be greater than or equal to startSec"
  });

export const adminAnimeSchema = z.object({
  slug: z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(80),
  title: z.string().trim().min(1).max(160),
  altTitles: z.array(z.string().trim().min(1).max(160)).max(12).default([]),
  synopsis: z.string().trim().min(1).max(4000),
  poster: z.string().min(1).max(600),
  banner: z.string().min(1).max(600),
  year: z.number().int().min(1917).max(2100),
  season: z.enum(seasonNames),
  status: z.enum(airingStatuses).default("FINISHED"),
  ratingAvg: z.number().min(0).max(10).default(0),
  ageRating: z.string().trim().min(1).max(12).default("PG-13"),
  audioModes: z.array(z.enum(["SUB", "DUB"])).default(["SUB"]),
  popularity: z.number().int().min(0).max(1_000_000).default(0),
  studioName: z.string().trim().max(80).optional(),
  genres: z.array(z.string().trim().min(1).max(40)).max(12).default([])
});

export const adminAnimeUpdateSchema = adminAnimeSchema.partial();

export const adminSeasonSchema = z.object({
  number: z.number().int().min(1).max(99),
  title: z.string().trim().min(1).max(120),
  synopsis: z.string().trim().max(2000).nullable().optional()
});

export const adminEpisodeSchema = z.object({
  seasonId: z.number().int().positive(),
  number: z.number().int().min(0).max(9999),
  title: z.string().trim().min(1).max(200),
  synopsis: z.string().trim().max(2000).default(""),
  durationSec: z.number().int().min(0).max(86400).default(1440),
  thumb: z.string().max(600).nullable().optional(),
  airDate: z.string().datetime().nullable().optional(),
  arc: z.string().trim().max(80).nullable().optional(),
  isFiller: z.boolean().default(false),
  audioMode: z.enum(["SUB", "DUB"]).default("SUB")
});

export const adminEpisodeUpdateSchema = adminEpisodeSchema.partial();

/** Allowed upload types and extensions. Anything else is rejected at presign. */
export const UPLOAD_RULES = {
  artwork: {
    maxBytes: 8 * 1024 * 1024,
    types: {
      "image/jpeg": [".jpg", ".jpeg"],
      "image/png": [".png"],
      "image/webp": [".webp"],
      "image/avif": [".avif"]
    } as Record<string, string[]>
  },
  media: {
    maxBytes: 8 * 1024 * 1024 * 1024,
    types: {
      "video/mp4": [".mp4"],
      "video/webm": [".webm"],
      "video/quicktime": [".mov"],
      "video/x-matroska": [".mkv"]
    } as Record<string, string[]>
  }
} as const;

export const adminMediaSchema = z
  .object({
    providerId: z.string().trim().regex(/^[a-z0-9][a-z0-9-]{1,40}$/).default("owned-media"),
    sourceUrl: z.string().url().max(2000).optional(),
    storageKey: z.string().trim().min(1).max(400).optional(),
    audioMode: z.enum(["SUB", "DUB"]).default("SUB")
  })
  .refine((value) => Boolean(value.sourceUrl || value.storageKey), {
    message: "Provide sourceUrl or storageKey"
  })
  .refine(
    (value) => !value.storageKey || /^(media\/uploads|artwork|media)\/[A-Za-z0-9._-]+$/.test(value.storageKey),
    { message: "storageKey must point inside the owned upload prefix" }
  );

export const adminPresignSchema = z
  .object({
    filename: z.string().trim().min(1).max(200),
    contentType: z.string().trim().min(1).max(120),
    kind: z.enum(["artwork", "media"]).default("artwork")
  })
  .strict();

/** Provider config is a flat map of short primitive values; no nested payloads. */
export const adminProviderUpdateSchema = z
  .object({
    label: z.string().trim().min(1).max(80).optional(),
    enabled: z.boolean().optional(),
    external: z.boolean().optional(),
    config: z
      .record(
        z.string().regex(/^[A-Za-z0-9_.-]{1,64}$/),
        z.union([z.string().max(4000), z.number().finite(), z.boolean(), z.null()])
      )
      .refine((value) => Object.keys(value).length <= 40, { message: "Too many config keys" })
      .optional()
  })
  .strict();

export const adminFlagSchema = z.object({
  enabled: z.boolean(),
  description: z.string().trim().max(240).optional()
});

export const adminRoleSchema = z.object({
  role: z.enum(["USER", "ADMIN"])
});

export type SignupInput = z.input<typeof signupSchema>;
export type LoginInput = z.input<typeof loginSchema>;
export type ProfileCreateInput = z.input<typeof profileCreateSchema>;
export type ProgressInput = z.input<typeof progressSchema>;
export type AdminAnimeInput = z.input<typeof adminAnimeSchema>;
