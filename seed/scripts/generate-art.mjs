// Generates every static demo asset under apps/web/public:
//   demo-art/<slug>/{poster,banner,thumb}.svg   - gradient placeholder art per title
//   demo-subs/ssa-sample-{en,es}.vtt            - sample WebVTT tracks
//   avatars/avatar-{1..10}.svg                  - profile avatars
// Run from repo root: node seed/scripts/generate-art.mjs
// Titles and palettes are read from seed/src/data.ts so art never drifts from the catalog.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..", "..");
const publicDir = join(repoRoot, "apps", "web", "public");

function parseAnime() {
  const source = readFileSync(join(here, "..", "src", "data.ts"), "utf8");
  const blocks = source.slice(source.indexOf("export const SEED_ANIME"), source.indexOf("export const GENRE_NAMES"));
  const entries = [];
  const re = /slug:\s*"([^"]+)"[\s\S]*?title:\s*"([^"]+)"[\s\S]*?palette:\s*\["([^"]+)",\s*"([^"]+)"\]/g;
  let match;
  while ((match = re.exec(blocks)) !== null) {
    entries.push({ slug: match[1], title: match[2], accent: match[3], dark: match[4] });
  }
  if (entries.length === 0) throw new Error("No anime parsed from seed/src/data.ts");
  return entries;
}

function esc(value) {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function hashOf(text) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function rng(seed) {
  let state = seed || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return ((state >>> 0) % 100000) / 100000;
  };
}

function wrapTitle(title, maxChars) {
  const words = title.split(/\s+/);
  const lines = [];
  let line = "";
  for (const word of words) {
    if (!line) line = word;
    else if ((line + " " + word).length <= maxChars) line += " " + word;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function shapes(seed, width, height, accent, count = 7) {
  const rnd = rng(seed);
  let out = "";
  for (let i = 0; i < count; i += 1) {
    const kind = i % 3;
    const x = Math.round(rnd() * width);
    const y = Math.round(rnd() * height);
    const size = Math.round((0.12 + rnd() * 0.35) * Math.min(width, height));
    const opacity = (0.06 + rnd() * 0.2).toFixed(2);
    if (kind === 0) {
      out += `<circle cx="${x}" cy="${y}" r="${size}" fill="${accent}" opacity="${opacity}"/>`;
    } else if (kind === 1) {
      const w = size * 2;
      const h = Math.max(4, Math.round(size * 0.08));
      out += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="#ffffff" opacity="${(Number(opacity) * 0.6).toFixed(2)}" transform="rotate(-18 ${x} ${y})"/>`;
    } else {
      const pts = [];
      for (let p = 0; p < 3; p += 1) {
        pts.push(`${x + Math.round((rnd() - 0.5) * size * 2)},${y + Math.round((rnd() - 0.5) * size * 2)}`);
      }
      out += `<polygon points="${pts.join(" ")}" fill="${accent}" opacity="${opacity}"/>`;
    }
  }
  return out;
}

function skyline(width, height, accent) {
  const rnd = rng(Math.round(width * height));
  let out = "";
  const base = height;
  let x = 0;
  while (x < width) {
    const w = 24 + Math.round(rnd() * 52);
    const h = Math.round((0.1 + rnd() * 0.3) * height);
    out += `<rect x="${x}" y="${base - h}" width="${w}" height="${h}" fill="#000" opacity="0.42"/>`;
    const cols = Math.max(1, Math.floor(w / 16));
    for (let c = 0; c < cols; c += 1) {
      for (let r = 0; r < Math.floor(h / 22); r += 1) {
        if (rnd() > 0.55) {
          out += `<rect x="${x + 6 + c * 15}" y="${base - h + 8 + r * 20}" width="5" height="7" fill="${accent}" opacity="${(0.25 + rnd() * 0.5).toFixed(2)}"/>`;
        }
      }
    }
    x += w + 6 + Math.round(rnd() * 10);
  }
  return out;
}

function posterSvg(anime) {
  const w = 600;
  const h = 900;
  const seed = hashOf(anime.slug);
  const lines = wrapTitle(anime.title, 11);
  const titleSize = lines.length > 2 ? 54 : 66;
  const startY = 610 - (lines.length - 1) * (titleSize * 0.56);
  const text = lines
    .map(
      (line, index) =>
        `<text x="44" y="${Math.round(startY + index * titleSize * 1.05)}" font-family="Segoe UI, Arial, sans-serif" font-size="${titleSize}" font-weight="800" fill="#ffffff" letter-spacing="-1">${esc(line)}</text>`
    )
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(anime.title)} poster">
<defs>
<linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${anime.accent}"/><stop offset="0.55" stop-color="${anime.dark}"/><stop offset="1" stop-color="#07070a"/></linearGradient>
<linearGradient id="f" x1="0" y1="0.45" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.82"/></linearGradient>
</defs>
<rect width="${w}" height="${h}" fill="url(#g)"/>
${shapes(seed, w, h, anime.accent, 9)}
${skyline(w, h, anime.accent)}
<rect y="420" width="${w}" height="${h - 420}" fill="url(#f)"/>
<rect x="44" y="44" width="112" height="34" rx="17" fill="#000" opacity="0.55"/>
<text x="100" y="67" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="17" font-weight="800" fill="#f47521" letter-spacing="3">SSA</text>
${text}
<text x="46" y="846" font-family="Segoe UI, Arial, sans-serif" font-size="19" font-weight="700" fill="${anime.accent}" letter-spacing="4">SSA ORIGINAL</text>
<rect x="44" y="862" width="72" height="5" rx="2.5" fill="#f47521"/>
</svg>`;
}

function bannerSvg(anime) {
  const w = 1600;
  const h = 600;
  const seed = hashOf(anime.slug + "banner");
  const lines = wrapTitle(anime.title, 22);
  const titleSize = lines.length > 1 ? 84 : 104;
  const startY = 330 - (lines.length - 1) * (titleSize * 0.5);
  const text = lines
    .map(
      (line, index) =>
        `<text x="96" y="${Math.round(startY + index * titleSize * 1.02)}" font-family="Segoe UI, Arial, sans-serif" font-size="${titleSize}" font-weight="800" fill="#ffffff" letter-spacing="-2">${esc(line)}</text>`
    )
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(anime.title)} banner">
<defs>
<linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${anime.dark}"/><stop offset="0.6" stop-color="${anime.accent}"/><stop offset="1" stop-color="${anime.dark}"/></linearGradient>
<linearGradient id="l" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#07070a" stop-opacity="0.86"/><stop offset="0.62" stop-color="#07070a" stop-opacity="0.2"/><stop offset="1" stop-color="#07070a" stop-opacity="0"/></linearGradient>
</defs>
<rect width="${w}" height="${h}" fill="url(#g)"/>
${shapes(seed, w, h, anime.accent, 10)}
${skyline(w, h, anime.accent)}
<rect width="${w}" height="${h}" fill="url(#l)"/>
<text x="96" y="150" font-family="Segoe UI, Arial, sans-serif" font-size="24" font-weight="800" fill="#f47521" letter-spacing="6">SSA ORIGINAL</text>
${text}
<rect x="96" y="${Math.round(startY + lines.length * titleSize * 1.02 + 6)}" width="120" height="7" rx="3.5" fill="#f47521"/>
<text x="96" y="${Math.round(startY + lines.length * titleSize * 1.02 + 46)}" font-family="Segoe UI, Arial, sans-serif" font-size="24" fill="#d8d8de">Stream free. No ads. No paywall.</text>
</svg>`;
}

function thumbSvg(anime, seasonNumber, episodeNumber) {
  const w = 640;
  const h = 360;
  const seed = hashOf(`${anime.slug}:${seasonNumber}:${episodeNumber}`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(anime.title)} episode thumbnail">
<defs>
<linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${anime.accent}"/><stop offset="0.6" stop-color="${anime.dark}"/><stop offset="1" stop-color="#060609"/></linearGradient>
<linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.72"/></linearGradient>
</defs>
<rect width="${w}" height="${h}" fill="url(#g)"/>
${shapes(seed, w, h, anime.accent, 6)}
${skyline(w, h, anime.accent)}
<rect y="200" width="${w}" height="160" fill="url(#f)"/>
<text x="26" y="62" font-family="Segoe UI, Arial, sans-serif" font-size="15" font-weight="800" fill="#f47521" letter-spacing="4">SSA</text>
<text x="26" y="316" font-family="Segoe UI, Arial, sans-serif" font-size="24" font-weight="800" fill="#ffffff">S${seasonNumber} · E${episodeNumber}</text>
<text x="26" y="342" font-family="Segoe UI, Arial, sans-serif" font-size="15" fill="#d8d8de">${esc(anime.title)}</text>
</svg>`;
}

function avatarSvg(index) {
  const palettes = [
    ["#f47521", "#3b1d08"],
    ["#ff4d8d", "#3a0f24"],
    ["#7b5cff", "#1c1440"],
    ["#3ddc97", "#0f2a20"],
    ["#4fc3f7", "#0c2433"],
    ["#ffd54f", "#3a2c0a"],
    ["#ff8a65", "#3a1810"],
    ["#b39ddb", "#211a3a"],
    ["#4db6ac", "#0f2724"],
    ["#f06292", "#38101f"]
  ];
  const [accent, dark] = palettes[(index - 1) % palettes.length];
  const hairSeed = rng(index * 7919);
  const hairstyle = index % 4;
  const hair = ["#1b1410", "#3b2416", "#6b4a2b", "#d9b27c"][index % 4];
  let hairShape;
  if (hairstyle === 0) {
    hairShape = `<path d="M56 86 Q64 34 128 34 Q192 34 200 86 Q188 64 128 60 Q68 64 56 86 Z" fill="${hair}"/>`;
  } else if (hairstyle === 1) {
    hairShape = `<path d="M52 98 Q52 32 128 32 Q204 32 204 98 L204 150 Q186 110 180 78 Q128 58 76 78 Q70 110 52 150 Z" fill="${hair}"/>`;
  } else if (hairstyle === 2) {
    hairShape = `<path d="M60 78 Q72 34 128 34 Q184 34 196 78 Q160 56 128 62 Q100 50 60 78 Z" fill="${hair}"/><circle cx="128" cy="30" r="18" fill="${hair}"/>`;
  } else {
    hairShape = `<path d="M56 92 Q56 38 128 38 Q200 38 200 92 L212 160 Q186 122 176 84 Q128 66 80 84 Q70 122 44 160 Z" fill="${hair}"/>`;
  }
  const eyeShift = Math.round((hairSeed() - 0.5) * 4);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256" role="img" aria-label="Avatar ${index}">
<defs>
<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${accent}"/><stop offset="1" stop-color="${dark}"/></linearGradient>
<clipPath id="c"><circle cx="128" cy="128" r="128"/></clipPath>
</defs>
<g clip-path="url(#c)">
<rect width="256" height="256" fill="url(#bg)"/>
<circle cx="${40 + index * 14}" cy="${36 + index * 9}" r="56" fill="#ffffff" opacity="0.08"/>
<path d="M28 256 Q34 190 96 172 L160 172 Q222 190 228 256 Z" fill="${index % 2 === 0 ? "#f4f4f7" : "#17171c"}"/>
<rect x="108" y="146" width="40" height="40" rx="14" fill="#f2c6a0"/>
<ellipse cx="128" cy="112" rx="58" ry="64" fill="#f7d2b0"/>
${hairShape}
<circle cx="${100 + eyeShift}" cy="116" r="6" fill="#1a1410"/>
<circle cx="${156 + eyeShift}" cy="116" r="6" fill="#1a1410"/>
<circle cx="${102 + eyeShift}" cy="114" r="2" fill="#ffffff"/>
<circle cx="${158 + eyeShift}" cy="114" r="2" fill="#ffffff"/>
<path d="M112 144 Q128 156 144 144" stroke="#7a3b2e" stroke-width="4" fill="none" stroke-linecap="round"/>
<circle cx="86" cy="134" r="8" fill="${accent}" opacity="0.35"/>
<circle cx="170" cy="134" r="8" fill="${accent}" opacity="0.35"/>
</g>
</svg>`;
}

const EN_CUES = [
  ["00:00:01.000", "00:00:05.000", "SSA demo subtitle track - English"],
  ["00:00:05.500", "00:00:10.000", "This sample track is shared by every seeded episode."],
  ["00:00:10.500", "00:00:15.000", "Streaming free, with no ads and no paywall."],
  ["00:00:15.500", "00:00:20.000", "The sun comes up over the hills and the day begins."],
  ["00:00:20.500", "00:00:25.000", "Somewhere past the ridge, a river finds its way down."],
  ["00:00:25.500", "00:00:30.000", "Every journey starts with one quiet step."],
  ["00:00:30.500", "00:00:35.000", "The city hums below, waking one window at a time."],
  ["00:00:35.500", "00:00:40.000", "Keep watching - the next episode starts automatically."],
  ["00:00:40.500", "00:00:45.000", "You can change audio, subtitles and quality at any time."],
  ["00:00:45.500", "00:00:50.000", "Press S to skip the intro when it appears."],
  ["00:00:50.500", "00:00:55.000", "A small light in the distance, growing brighter."],
  ["00:00:55.500", "00:01:00.000", "Hold on - we are almost there."],
  ["00:01:00.500", "00:01:05.000", "The wind carries the sound of bells across the valley."],
  ["00:01:05.500", "00:01:10.000", "Nothing is lost that was truly remembered."],
  ["00:01:10.500", "00:01:15.000", "Look how far the skyline stretches tonight."],
  ["00:01:15.500", "00:01:20.000", "Thank you for watching on SSA."],
  ["00:01:20.500", "00:01:26.000", "This is a placeholder subtitle for the demo stream."],
  ["00:01:26.500", "00:01:32.000", "Enjoy the episode - more SSA Originals are waiting."],
  ["00:01:32.500", "00:01:39.000", "The demo video loops after a few minutes, so feel free to seek."],
  ["00:01:39.500", "00:01:46.000", "Subtitles can be restyled from the player settings menu."],
  ["00:01:46.500", "00:01:53.000", "Or switch them off entirely if you prefer dubbed audio."],
  ["00:01:53.500", "00:02:00.000", "SSA - free anime, zero ads."]
];

const ES_CUES = [
  ["00:00:01.000", "00:00:05.000", "Pista de subtítulos de demostración - Español"],
  ["00:00:05.500", "00:00:10.000", "Esta pista se comparte en todos los episodios de prueba."],
  ["00:00:10.500", "00:00:15.000", "Disfruta gratis, sin anuncios y sin muros de pago."],
  ["00:00:15.500", "00:00:20.000", "El sol sale sobre las colinas y comienza el día."],
  ["00:00:20.500", "00:00:25.000", "Más allá de la cresta, un río encuentra su camino."],
  ["00:00:25.500", "00:00:30.000", "Todo viaje empieza con un paso silencioso."],
  ["00:00:30.500", "00:00:35.000", "La ciudad zumba abajo, despertando ventana a ventana."],
  ["00:00:35.500", "00:00:40.000", "Sigue mirando: el próximo episodio empieza solo."],
  ["00:00:40.500", "00:00:45.000", "Puedes cambiar audio, subtítulos y calidad cuando quieras."],
  ["00:00:45.500", "00:00:50.000", "Pulsa S para saltar la intro cuando aparezca."],
  ["00:00:50.500", "00:00:55.000", "Una pequeña luz a lo lejos, cada vez más brillante."],
  ["00:00:55.500", "00:01:00.000", "Espera, ya casi llegamos."],
  ["00:01:00.500", "00:01:05.000", "El viento trae el sonido de campanas por el valle."],
  ["00:01:05.500", "00:01:10.000", "Nada se pierde de lo que de verdad se recuerda."],
  ["00:01:10.500", "00:01:15.000", "Mira hasta dónde llega el horizonte esta noche."],
  ["00:01:15.500", "00:01:20.000", "Gracias por ver SSA."],
  ["00:01:20.500", "00:01:26.000", "Este es un subtítulo de ejemplo para el video de prueba."],
  ["00:01:26.500", "00:01:32.000", "Disfruta el episodio: más Originales de SSA te esperan."],
  ["00:01:32.500", "00:01:39.000", "El video de prueba se repite; puedes adelantar sin problema."],
  ["00:01:39.500", "00:01:46.000", "Los subtítulos se pueden personalizar en el menú del reproductor."],
  ["00:01:46.500", "00:01:53.000", "O desactivarlos si prefieres el audio doblado."],
  ["00:01:53.500", "00:02:00.000", "SSA: anime gratis, cero anuncios."]
];

function vtt(cues) {
  return (
    "WEBVTT\n\n" +
    cues.map((cue, index) => `${index + 1}\n${cue[0]} --> ${cue[1]}\n${cue[2]}\n`).join("\n")
  );
}

function main() {
  const anime = parseAnime();
  for (const entry of anime) {
    const dir = join(publicDir, "demo-art", entry.slug);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "poster.svg"), posterSvg(entry), "utf8");
    writeFileSync(join(dir, "banner.svg"), bannerSvg(entry), "utf8");
    writeFileSync(join(dir, "thumb.svg"), thumbSvg(entry, 1, 1), "utf8");
    for (let season = 1; season <= 2; season += 1) {
      for (let ep = 1; ep <= 12; ep += 1) {
        writeFileSync(join(dir, `s${season}-e${ep}.svg`), thumbSvg(entry, season, ep), "utf8");
      }
    }
  }
  mkdirSync(join(publicDir, "demo-subs"), { recursive: true });
  writeFileSync(join(publicDir, "demo-subs", "ssa-sample-en.vtt"), vtt(EN_CUES), "utf8");
  writeFileSync(join(publicDir, "demo-subs", "ssa-sample-es.vtt"), vtt(ES_CUES), "utf8");
  mkdirSync(join(publicDir, "avatars"), { recursive: true });
  for (let index = 1; index <= 10; index += 1) {
    writeFileSync(join(publicDir, "avatars", `avatar-${index}.svg`), avatarSvg(index), "utf8");
  }
  console.log(`Generated art for ${anime.length} titles (poster, banner, 24 episode thumbs each), 2 VTT tracks and 10 avatars in ${publicDir}`);
}

main();
