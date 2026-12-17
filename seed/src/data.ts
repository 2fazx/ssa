export type SeedSeason = "WINTER" | "SPRING" | "SUMMER" | "FALL";
export type SeedStatus = "AIRING" | "FINISHED" | "UPCOMING";

export interface SeedAnime {
  slug: string;
  title: string;
  altTitles: string[];
  synopsis: string;
  year: number;
  season: SeedSeason;
  status: SeedStatus;
  ratingAvg: number;
  ageRating: string;
  audioModes: ("SUB" | "DUB")[];
  popularity: number;
  genres: string[];
  studio: string;
  /** Two colours used by the generated placeholder art. */
  palette: [string, string];
  /** Story arcs, one per season, used for episode banners. */
  arcs: [string, string];
  /** Titles with a full English dub track on every episode. */
  dubbed: boolean;
}

/**
 * 24 SSA Originals. Every title, synopsis and name here is original to SSA;
 * placeholder artwork is generated from each title's palette.
 */
export const SEED_ANIME: SeedAnime[] = [
  {
    slug: "neon-skyline",
    title: "Neon Skyline",
    altTitles: ["Neon Skyline: Afterglow"],
    synopsis:
      "A courier with a cracked visor runs packages across a rain-soaked megacity where the skyline itself is a billboard and every rooftop hides a rival crew. When a delivery turns out to be a person, she has one night to decide which side of the glass she belongs on.",
    year: 2026,
    season: "WINTER",
    status: "AIRING",
    ratingAvg: 8.9,
    ageRating: "TV-14",
    audioModes: ["SUB", "DUB"],
    popularity: 982_000,
    genres: ["Action", "Sci-Fi", "Drama"],
    studio: "SSA Originals",
    palette: ["#ff4d8d", "#2b1a4a"],
    arcs: ["Glass Courier", "The Human Parcel"],
    dubbed: true
  },
  {
    slug: "blade-of-the-lantern",
    title: "Blade of the Lantern",
    altTitles: ["Lantern Blade"],
    synopsis:
      "In an age of dying gods, a lantern-keeper's daughter inherits a sword that burns only in the dark. She walks the mountain roads hunting the things that used to be worshipped, and the things that still are.",
    year: 2025,
    season: "FALL",
    status: "AIRING",
    ratingAvg: 9.2,
    ageRating: "TV-MA",
    audioModes: ["SUB", "DUB"],
    popularity: 1_240_000,
    genres: ["Action", "Fantasy", "Supernatural"],
    studio: "SSA Originals",
    palette: ["#f47521", "#1a1410"],
    arcs: ["The Long Night", "Ash Pilgrims"],
    dubbed: true
  },
  {
    slug: "moonlit-synthwave",
    title: "Moonlit Synthwave",
    altTitles: ["Midnight Frequency"],
    synopsis:
      "Two rival late-night radio hosts in 1987 Osaka discover that the static between their stations carries messages from a city that does not exist yet. They have one summer to answer before the signal closes for good.",
    year: 2026,
    season: "SPRING",
    status: "FINISHED",
    ratingAvg: 8.6,
    ageRating: "TV-14",
    audioModes: ["SUB"],
    popularity: 640_000,
    genres: ["Music", "Sci-Fi", "Romance"],
    studio: "SSA Originals",
    palette: ["#7b5cff", "#120f2b"],
    arcs: ["Static Summer", "The Last Broadcast"],
    dubbed: false
  },
  {
    slug: "pepper-and-the-dragon",
    title: "Pepper and the Dragon",
    altTitles: ["Pepper & Rook"],
    synopsis:
      "A nine-year-old inventor and a dragon who is afraid of heights open a repair shop for broken magic. Their first customer brings a clockwork heart that will stop at midnight unless they can find the girl it belonged to.",
    year: 2025,
    season: "SUMMER",
    status: "FINISHED",
    ratingAvg: 8.1,
    ageRating: "TV-Y7",
    audioModes: ["SUB", "DUB"],
    popularity: 512_000,
    genres: ["Adventure", "Comedy", "Kids"],
    studio: "SSA Originals",
    palette: ["#3ddc97", "#1b2b24"],
    arcs: ["The Repair Shop", "Clockwork Heart"],
    dubbed: true
  },
  {
    slug: "starlight-delivery",
    title: "Starlight Delivery",
    altTitles: ["Starlight Express Service"],
    synopsis:
      "A postal service that delivers letters between the living and the recently departed. Its newest courier cannot read the addresses, and every wrong door opens onto a life that ended too early.",
    year: 2026,
    season: "WINTER",
    status: "AIRING",
    ratingAvg: 8.4,
    ageRating: "TV-PG",
    audioModes: ["SUB"],
    popularity: 470_000,
    genres: ["Drama", "Supernatural", "Slice of Life"],
    studio: "SSA Originals",
    palette: ["#ffd54f", "#1c1a24"],
    arcs: ["Return to Sender", "The Undelivered"],
    dubbed: false
  },
  {
    slug: "tides-of-aster",
    title: "Tides of Aster",
    altTitles: ["Aster Tide Chronicles"],
    synopsis:
      "The tide around the island of Aster rises one metre every year, swallowing a street at a time. A salvage diver and a cartographer map the drowned town below while the council argues about the one road that still leads inland.",
    year: 2025,
    season: "SPRING",
    status: "FINISHED",
    ratingAvg: 8.7,
    ageRating: "TV-14",
    audioModes: ["SUB", "DUB"],
    popularity: 735_000,
    genres: ["Drama", "Fantasy", "Mystery"],
    studio: "SSA Originals",
    palette: ["#4fc3f7", "#0b2233"],
    arcs: ["The Drowned Streets", "High Water"],
    dubbed: true
  },
  {
    slug: "kitchen-of-stars",
    title: "Kitchen of Stars",
    altTitles: ["Star Kitchen"],
    synopsis:
      "A chef who lost her sense of taste opens a twelve-seat restaurant on a station platform where the trains never stop. Every dish she plates is a memory someone else has been trying to forget.",
    year: 2026,
    season: "WINTER",
    status: "AIRING",
    ratingAvg: 8.3,
    ageRating: "TV-PG",
    audioModes: ["SUB"],
    popularity: 388_000,
    genres: ["Slice of Life", "Drama", "Food"],
    studio: "SSA Originals",
    palette: ["#ff8a3d", "#2a1c14"],
    arcs: ["Twelve Seats", "Platform Seven"],
    dubbed: false
  },
  {
    slug: "ghost-frequency",
    title: "Ghost Frequency",
    altTitles: ["Ghost Freq"],
    synopsis:
      "A late-night radio host starts receiving tomorrow's news a day early. At first it is a party trick. Then the broadcast includes her own obituary, and the station manager stops coming to work.",
    year: 2026,
    season: "WINTER",
    status: "AIRING",
    ratingAvg: 8.8,
    ageRating: "TV-MA",
    audioModes: ["SUB", "DUB"],
    popularity: 860_000,
    genres: ["Thriller", "Sci-Fi", "Horror"],
    studio: "SSA Originals",
    palette: ["#00e5a0", "#0c1a18"],
    arcs: ["Tomorrow's News", "Dead Air"],
    dubbed: true
  },
  {
    slug: "paper-moon-brigade",
    title: "Paper Moon Brigade",
    altTitles: ["The Paper Moon Unit"],
    synopsis:
      "Five military school dropouts steal a decommissioned lunar lander and start a courier company on the dark side of the Moon. The only rule is that nothing they deliver can be traced back to Earth.",
    year: 2025,
    season: "FALL",
    status: "FINISHED",
    ratingAvg: 8.0,
    ageRating: "TV-14",
    audioModes: ["SUB"],
    popularity: 420_000,
    genres: ["Sci-Fi", "Action", "Comedy"],
    studio: "SSA Originals",
    palette: ["#b0bec5", "#1c1f26"],
    arcs: ["Lunar Couriers", "Dark Side Run"],
    dubbed: false
  },
  {
    slug: "the-quiet-hour",
    title: "The Quiet Hour",
    altTitles: ["Quiet Hour"],
    synopsis:
      "Every night at 3 a.m. the city goes silent for exactly sixty minutes. Only one boy can move during it, and he has spent four years trying to find out why the silence always ends at the same address.",
    year: 2026,
    season: "SPRING",
    status: "FINISHED",
    ratingAvg: 8.5,
    ageRating: "TV-14",
    audioModes: ["SUB", "DUB"],
    popularity: 615_000,
    genres: ["Mystery", "Supernatural", "Thriller"],
    studio: "SSA Originals",
    palette: ["#9575cd", "#171322"],
    arcs: ["Sixty Minutes", "The Address"],
    dubbed: true
  },
  {
    slug: "iron-orchard",
    title: "Iron Orchard",
    altTitles: ["The Iron Orchard"],
    synopsis:
      "A farming colony grows machines instead of fruit. When the harvest starts producing copies of the colonists, the eldest daughter has to decide which version of her mother to let through the gate.",
    year: 2025,
    season: "SUMMER",
    status: "FINISHED",
    ratingAvg: 8.2,
    ageRating: "TV-MA",
    audioModes: ["SUB"],
    popularity: 356_000,
    genres: ["Sci-Fi", "Drama", "Horror"],
    studio: "SSA Originals",
    palette: ["#a1887f", "#1d1a17"],
    arcs: ["Harvest", "The Gate"],
    dubbed: false
  },
  {
    slug: "saltwater-hearts",
    title: "Saltwater Hearts",
    altTitles: ["Salt Water Hearts"],
    synopsis:
      "A swim team in a coastal town trains for a championship that may never happen: the pool is slowly filling with seawater, and something in the bay has started swimming laps at night.",
    year: 2026,
    season: "SUMMER",
    status: "UPCOMING",
    ratingAvg: 7.9,
    ageRating: "TV-14",
    audioModes: ["SUB"],
    popularity: 288_000,
    genres: ["Sports", "Drama", "Romance"],
    studio: "SSA Originals",
    palette: ["#4dd0e1", "#0e2430"],
    arcs: ["The Bay", "Night Laps"],
    dubbed: false
  },
  {
    slug: "the-cartographers-lie",
    title: "The Cartographer's Lie",
    altTitles: ["Map of the Missing"],
    synopsis:
      "A mapmaker is hired to chart a valley that does not appear on any survey. Every version she draws comes back with one extra road, one extra town, and her own name on a street sign.",
    year: 2025,
    season: "WINTER",
    status: "FINISHED",
    ratingAvg: 8.6,
    ageRating: "TV-14",
    audioModes: ["SUB", "DUB"],
    popularity: 590_000,
    genres: ["Mystery", "Fantasy", "Drama"],
    studio: "SSA Originals",
    palette: ["#ffcc80", "#231d14"],
    arcs: ["The Unsurveyed Valley", "One More Road"],
    dubbed: true
  },
  {
    slug: "orbit-of-small-things",
    title: "Orbit of Small Things",
    altTitles: ["Small Orbits"],
    synopsis:
      "A repair crew on a derelict space station keeps a garden alive with recycled light. When the station's orbit starts to decay, they have to choose what to save: the garden, the station, or the last shuttle home.",
    year: 2026,
    season: "FALL",
    status: "UPCOMING",
    ratingAvg: 8.1,
    ageRating: "TV-PG",
    audioModes: ["SUB"],
    popularity: 245_000,
    genres: ["Sci-Fi", "Slice of Life", "Drama"],
    studio: "SSA Originals",
    palette: ["#81c784", "#101a14"],
    arcs: ["Decay", "The Last Shuttle"],
    dubbed: false
  },
  {
    slug: "wolf-in-the-wardrobe",
    title: "Wolf in the Wardrobe",
    altTitles: ["Wardrobe Wolf"],
    synopsis:
      "A fashion house's new intern discovers the archive room is bigger on the inside, and that every coat in it belonged to someone who has been erased from history. The wolf wants its coat back.",
    year: 2025,
    season: "SPRING",
    status: "FINISHED",
    ratingAvg: 8.0,
    ageRating: "TV-14",
    audioModes: ["SUB", "DUB"],
    popularity: 402_000,
    genres: ["Fantasy", "Mystery", "Comedy"],
    studio: "SSA Originals",
    palette: ["#e57373", "#20141a"],
    arcs: ["The Archive Room", "Erased"],
    dubbed: true
  },
  {
    slug: "signal-to-noise",
    title: "Signal to Noise",
    altTitles: ["S2N"],
    synopsis:
      "A sound engineer who can hear lies records a confession that was never spoken. Tracking the voice leads her through the city's dead zones, where every microphone is a witness and none of them agree.",
    year: 2026,
    season: "WINTER",
    status: "AIRING",
    ratingAvg: 8.7,
    ageRating: "TV-MA",
    audioModes: ["SUB", "DUB"],
    popularity: 705_000,
    genres: ["Thriller", "Mystery", "Sci-Fi"],
    studio: "SSA Originals",
    palette: ["#ff6e6e", "#1a1214"],
    arcs: ["Dead Zones", "The Unspoken"],
    dubbed: true
  },
  {
    slug: "the-last-ramen-shop",
    title: "The Last Ramen Shop",
    altTitles: ["Ramen at the End"],
    synopsis:
      "At the end of a shopping arcade scheduled for demolition, one ramen shop stays open. Its owner serves a different bowl to every customer and never writes down the recipe. The city wants the lot. The regulars want one more winter.",
    year: 2025,
    season: "FALL",
    status: "FINISHED",
    ratingAvg: 8.4,
    ageRating: "TV-PG",
    audioModes: ["SUB"],
    popularity: 333_000,
    genres: ["Slice of Life", "Drama", "Food"],
    studio: "SSA Originals",
    palette: ["#ffab40", "#211a12"],
    arcs: ["The Arcade", "One More Winter"],
    dubbed: false
  },
  {
    slug: "glasswing",
    title: "Glasswing",
    altTitles: ["Glass Wing"],
    synopsis:
      "A girl born with transparent wings is hidden in a greenhouse by her grandmother. When the greenhouse is sold, she has to learn to fly in a city that would rather she stayed a rumour.",
    year: 2026,
    season: "SPRING",
    status: "FINISHED",
    ratingAvg: 8.2,
    ageRating: "TV-PG",
    audioModes: ["SUB", "DUB"],
    popularity: 376_000,
    genres: ["Fantasy", "Drama", "Coming of Age"],
    studio: "SSA Originals",
    palette: ["#b2ebf2", "#102022"],
    arcs: ["The Greenhouse", "Open Air"],
    dubbed: true
  },
  {
    slug: "seven-minutes-to-midnight",
    title: "Seven Minutes to Midnight",
    altTitles: ["Seven Minutes"],
    synopsis:
      "A night-shift security guard finds a countdown clock in an empty office tower. It has seven minutes left, it resets every night, and the building has one more floor than the blueprints show.",
    year: 2026,
    season: "FALL",
    status: "UPCOMING",
    ratingAvg: 8.0,
    ageRating: "TV-MA",
    audioModes: ["SUB"],
    popularity: 219_000,
    genres: ["Horror", "Thriller", "Mystery"],
    studio: "SSA Originals",
    palette: ["#ff5252", "#0f0d10"],
    arcs: ["The Countdown", "Floor Thirteen"],
    dubbed: false
  },
  {
    slug: "the-understudy",
    title: "The Understudy",
    altTitles: ["Understudy"],
    synopsis:
      "A stage understudy is finally called up on the night the lead vanishes. The script has changed, the audience knows her name, and the director insists the show has been running for years.",
    year: 2025,
    season: "SUMMER",
    status: "FINISHED",
    ratingAvg: 8.3,
    ageRating: "TV-14",
    audioModes: ["SUB", "DUB"],
    popularity: 358_000,
    genres: ["Drama", "Mystery", "Psychological"],
    studio: "SSA Originals",
    palette: ["#ce93d8", "#1a1220"],
    arcs: ["Opening Night", "The Long Run"],
    dubbed: true
  },
  {
    slug: "driftwood-saints",
    title: "Driftwood Saints",
    altTitles: ["Driftwood"],
    synopsis:
      "A fishing village builds a saint out of driftwood every spring and burns it every autumn. This year the saint walks into the sea before the fire, and the boats start coming back empty.",
    year: 2025,
    season: "WINTER",
    status: "FINISHED",
    ratingAvg: 8.5,
    ageRating: "TV-MA",
    audioModes: ["SUB"],
    popularity: 298_000,
    genres: ["Horror", "Folk", "Mystery"],
    studio: "SSA Originals",
    palette: ["#8d9e8a", "#151b16"],
    arcs: ["The Spring Saint", "Empty Boats"],
    dubbed: false
  },
  {
    slug: "hyperloop-detectives",
    title: "Hyperloop Detectives",
    altTitles: ["Loop Cops"],
    synopsis:
      "Two transit police officers work the fastest train in the world, where a murder can happen between stations and the suspect is always still on board. The train never stops. Neither do the cases.",
    year: 2026,
    season: "WINTER",
    status: "AIRING",
    ratingAvg: 8.4,
    ageRating: "TV-14",
    audioModes: ["SUB", "DUB"],
    popularity: 556_000,
    genres: ["Mystery", "Action", "Sci-Fi"],
    studio: "SSA Originals",
    palette: ["#64b5f6", "#111b26"],
    arcs: ["Between Stations", "The Terminal Case"],
    dubbed: true
  },
  {
    slug: "the-garden-that-remembers",
    title: "The Garden That Remembers",
    altTitles: ["Memory Garden"],
    synopsis:
      "A botanist inherits a garden where every plant stores a memory of the person who planted it. Selling the house means digging up a family's entire history, one root at a time.",
    year: 2026,
    season: "SPRING",
    status: "FINISHED",
    ratingAvg: 8.6,
    ageRating: "TV-PG",
    audioModes: ["SUB", "DUB"],
    popularity: 431_000,
    genres: ["Drama", "Fantasy", "Slice of Life"],
    studio: "SSA Originals",
    palette: ["#aed581", "#141c12"],
    arcs: ["Root Memory", "The Sale"],
    dubbed: true
  },
  {
    slug: "zero-gravity-blues",
    title: "Zero Gravity Blues",
    altTitles: ["ZG Blues"],
    synopsis:
      "A jazz band tours mining colonies on a ship held together by duct tape and debt. Their saxophonist is the only person who can hear the ore sing, and the mining company has just offered her a contract.",
    year: 2025,
    season: "FALL",
    status: "FINISHED",
    ratingAvg: 8.1,
    ageRating: "TV-14",
    audioModes: ["SUB"],
    popularity: 267_000,
    genres: ["Music", "Sci-Fi", "Drama"],
    studio: "SSA Originals",
    palette: ["#4db6ac", "#101c1a"],
    arcs: ["The Tour", "Ore Song"],
    dubbed: false
  }
];

export const GENRE_NAMES = Array.from(new Set(SEED_ANIME.flatMap((anime) => anime.genres))).sort();

export interface SeedUserSpec {
  email: string;
  password: string;
  displayName: string;
  role: "USER" | "ADMIN";
  profiles: { name: string; avatar: string; isKids?: boolean; maxAgeRating?: number | null }[];
}

const WEAK_PASSWORDS = new Set([
  "adminpass123!",
  "demopass123!",
  "password",
  "password123",
  "changeme",
  "changeme123"
]);

function readSeedPassword(env: NodeJS.ProcessEnv, key: "SEED_ADMIN_PASSWORD" | "SEED_DEMO_PASSWORD"): string {
  const value = env[key];
  if (!value) throw new Error(`[seed] ${key} is required — set a unique password of at least 12 characters in .env`);
  if (value.length < 12) throw new Error(`[seed] ${key} must be at least 12 characters`);
  if (WEAK_PASSWORDS.has(value.toLowerCase())) throw new Error(`[seed] ${key} still uses a previously published default password`);
  return value;
}

/**
 * Seed accounts come from the environment; no credentials are baked into the
 * repository. Both emails must be real addresses you control.
 */
export function seedUserSpecs(env: NodeJS.ProcessEnv = process.env): SeedUserSpec[] {
  const adminEmail = env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const demoEmail = env.SEED_DEMO_EMAIL?.trim().toLowerCase();
  if (!adminEmail || !adminEmail.includes("@")) throw new Error("[seed] SEED_ADMIN_EMAIL is required");
  if (!demoEmail || !demoEmail.includes("@")) throw new Error("[seed] SEED_DEMO_EMAIL is required");
  if (adminEmail === demoEmail) throw new Error("[seed] SEED_ADMIN_EMAIL and SEED_DEMO_EMAIL must differ");
  return [
    {
      email: adminEmail,
      password: readSeedPassword(env, "SEED_ADMIN_PASSWORD"),
      displayName: "SSA Admin",
      role: "ADMIN",
      profiles: [{ name: "Admin", avatar: "avatar-1" }]
    },
    {
      email: demoEmail,
      password: readSeedPassword(env, "SEED_DEMO_PASSWORD"),
      displayName: "Demo Viewer",
      role: "USER",
      profiles: [
        { name: "Rin", avatar: "avatar-3" },
        { name: "Momo", avatar: "avatar-6", isKids: true, maxAgeRating: 13 }
      ]
    }
  ];
}

export const SEED_FLAGS: { key: string; enabled: boolean; description: string }[] = [
  { key: "watch_party", enabled: true, description: "Watch parties: shared rooms with synced playback and chat." },
  { key: "offline_downloads", enabled: true, description: "Browser-side offline downloads for episodes." },
  { key: "push_notifications", enabled: true, description: "Web push notifications for reminders and new episodes." },
  { key: "comments", enabled: true, description: "Per-title comments on series pages." },
  { key: "external_providers", enabled: false, description: "Allow external embed providers. Off by default for a clean demo." },
  { key: "kids_pin", enabled: true, description: "Require a PIN when switching away from a kids profile." }
];
