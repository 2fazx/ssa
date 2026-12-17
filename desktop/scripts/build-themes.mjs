// Generates ui/js/themes.js + ui/css/themes.css from one theme table.
// Run from ssa/: node desktop/scripts/build-themes.mjs
import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const ui = resolve(here, "..", "ui");

const hexToRgb = (hex) => {
  const h = hex.replace("#", "");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
};
const rgb = (hex) => hexToRgb(hex).join(" ");
const rgba = (hex, a) => `rgba(${hexToRgb(hex).join(", ")}, ${a})`;
const mix = (hex, other, weight) => {
  const a = hexToRgb(hex);
  const b = hexToRgb(other);
  const c = a.map((v, i) => Math.round(v * (1 - weight) + b[i] * weight));
  return "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");
};
const lighten = (hex, w) => mix(hex, "#ffffff", w);
const darken = (hex, w) => mix(hex, "#0a0a0a", w);

const THEMES = [
  // ── core ──────────────────────────────────────────────────────────────
  { id: "dark", label: "Midnight", note: "Dark graphite · solid", group: "Core", scheme: "dark", glass: false, accent: "#f47521",
    bg: ["#0a0a0c", "#141416", "#0a0a0c"], amb: [["#ffffff", 0.08], ["#9a9aa6", 0.1], ["#ffffff", 0.045]], glow: [["#f47521", 0.16], ["#8b5cf6", 0.08]] },
  { id: "light", label: "Daylight", note: "Light grey · solid", group: "Core", scheme: "light", glass: false, accent: "#f47521",
    bg: ["#f5f5f7", "#ececf0", "#f5f5f7"], amb: [["#ffffff", 0.7], ["#d8dde8", 0.55], ["#ffffff", 0.5]], glow: [["#f47521", 0.1], ["#7aa7ff", 0.1]] },
  // ── glass ─────────────────────────────────────────────────────────────
  { id: "glass", label: "Graphite Glass", note: "Smoked frosted glass", group: "Glass", scheme: "dark", glass: true, accent: "#f47521",
    bg: ["#0b0b0e", "#16161b", "#0a0a0d"], amb: [["#ffffff", 0.1], ["#a8a8b8", 0.12], ["#ffffff", 0.06]], glow: [["#f47521", 0.2], ["#8b5cf6", 0.12]] },
  { id: "white-glass", label: "White Glass", note: "Frosted white glass", group: "Glass", scheme: "light", glass: true, accent: "#f47521",
    bg: ["#f2f3f6", "#e8ebf1", "#f4f5f8"], amb: [["#ffffff", 0.85], ["#c9d4ea", 0.55], ["#ffffff", 0.6]], glow: [["#f47521", 0.1], ["#7aa7ff", 0.12]] },
  { id: "black-glass", label: "Black Glass", note: "Obsidian glass · OLED black", group: "Glass", scheme: "dark", glass: true, accent: "#f47521",
    bg: ["#000000", "#08080a", "#000000"], amb: [["#ffffff", 0.09], ["#8e8e93", 0.1], ["#ffffff", 0.05]], glow: [["#f47521", 0.16], ["#ffffff", 0.07]] },
  // ── dark gradients ────────────────────────────────────────────────────
  { id: "aurora", label: "Aurora", note: "Teal + violet borealis", group: "Dark Gradients", scheme: "dark", glass: false, accent: "#5eead4",
    bg: ["#061014", "#0d1b24", "#071318"], amb: [["#5eead4", 0.22], ["#8b5cf6", 0.2], ["#22d3ee", 0.14]], glow: [["#5eead4", 0.26], ["#8b5cf6", 0.2]] },
  { id: "sunset", label: "Sunset", note: "Amber, rose + violet dusk", group: "Dark Gradients", scheme: "dark", glass: false, accent: "#ff8a3d",
    bg: ["#1a0d12", "#26121c", "#12080e"], amb: [["#ff8a3d", 0.22], ["#ff4d8d", 0.2], ["#a855f7", 0.16]], glow: [["#ff8a3d", 0.28], ["#ff4d8d", 0.2]] },
  { id: "ocean", label: "Deep Ocean", note: "Abyssal blue currents", group: "Dark Gradients", scheme: "dark", glass: false, accent: "#64d2ff",
    bg: ["#040d18", "#0a1a2e", "#04101d"], amb: [["#38bdf8", 0.2], ["#1d4ed8", 0.22], ["#22d3ee", 0.12]], glow: [["#38bdf8", 0.26], ["#2563eb", 0.22]] },
  { id: "nebula", label: "Nebula", note: "Violet + magenta star cloud", group: "Dark Gradients", scheme: "dark", glass: false, accent: "#c084fc",
    bg: ["#0d0718", "#1a0f2e", "#0a0614"], amb: [["#c084fc", 0.24], ["#f472b6", 0.16], ["#6366f1", 0.2]], glow: [["#c084fc", 0.3], ["#6366f1", 0.22]] },
  { id: "ember", label: "Ember", note: "Coal, fire + smoke", group: "Dark Gradients", scheme: "dark", glass: false, accent: "#ff7a45",
    bg: ["#140a07", "#22100a", "#0f0705"], amb: [["#ff7a45", 0.22], ["#ef4444", 0.18], ["#fbbf24", 0.1]], glow: [["#ff7a45", 0.28], ["#ef4444", 0.18]] },
  { id: "forest", label: "Forest", note: "Moss, emerald + mist", group: "Dark Gradients", scheme: "dark", glass: false, accent: "#4ade80",
    bg: ["#06110c", "#0c1f15", "#07130d"], amb: [["#4ade80", 0.2], ["#14b8a6", 0.16], ["#a3e635", 0.1]], glow: [["#4ade80", 0.24], ["#14b8a6", 0.18]] },
  { id: "rose", label: "Rose Quartz", note: "Crimson + orchid glow", group: "Dark Gradients", scheme: "dark", glass: false, accent: "#ff6482",
    bg: ["#140a0f", "#241018", "#10080c"], amb: [["#ff6482", 0.22], ["#fb7185", 0.16], ["#e879f9", 0.14]], glow: [["#ff6482", 0.26], ["#e879f9", 0.16]] },
  { id: "slate", label: "Blue Slate", note: "Steel blue blueprint", group: "Dark Gradients", scheme: "dark", glass: false, accent: "#93c5fd",
    bg: ["#0a0e14", "#141b25", "#090c11"], amb: [["#93c5fd", 0.16], ["#64748b", 0.22], ["#cbd5e1", 0.08]], glow: [["#60a5fa", 0.2], ["#64748b", 0.2]] },
  { id: "mono", label: "Monochrome", note: "Silver on graphite", group: "Dark Gradients", scheme: "dark", glass: false, accent: "#e5e5ea",
    bg: ["#0a0a0b", "#151517", "#0a0a0b"], amb: [["#ffffff", 0.1], ["#8e8e93", 0.12], ["#ffffff", 0.06]], glow: [["#ffffff", 0.1], ["#8e8e93", 0.12]] },
  { id: "neon", label: "Neon", note: "Electric cyan + hot magenta", group: "Dark Gradients", scheme: "dark", glass: false, accent: "#22d3ee",
    bg: ["#050816", "#0b1028", "#050714"], amb: [["#22d3ee", 0.2], ["#e879f9", 0.2], ["#6366f1", 0.16]], glow: [["#22d3ee", 0.26], ["#e879f9", 0.2]] },
  { id: "sand", label: "Sandstone", note: "Warm desert dunes", group: "Dark Gradients", scheme: "dark", glass: false, accent: "#e8b473",
    bg: ["#110e0a", "#1d1711", "#0d0b08"], amb: [["#e8b473", 0.18], ["#b45309", 0.16], ["#fde68a", 0.08]], glow: [["#e8b473", 0.22], ["#b45309", 0.16]] },
  { id: "arctic", label: "Arctic", note: "Ice field aurora", group: "Dark Gradients", scheme: "dark", glass: false, accent: "#7dd3fc",
    bg: ["#071118", "#0f1e2b", "#06101a"], amb: [["#e0f2fe", 0.16], ["#7dd3fc", 0.2], ["#38bdf8", 0.12]], glow: [["#7dd3fc", 0.24], ["#e0f2fe", 0.12]] },
  // ── light glass ───────────────────────────────────────────────────────
  { id: "sky-glass", label: "Sky Glass", note: "Frosted daylight blue", group: "Light Glass", scheme: "light", glass: true, accent: "#0a84ff",
    bg: ["#eef4fc", "#e2ecf9", "#f2f6fc"], amb: [["#ffffff", 0.8], ["#93c5fd", 0.5], ["#bfdbfe", 0.4]], glow: [["#60a5fa", 0.18], ["#a78bfa", 0.12]] },
  { id: "lilac-glass", label: "Lilac Glass", note: "Soft lavender frost", group: "Light Glass", scheme: "light", glass: true, accent: "#7c5cff",
    bg: ["#f3effc", "#e9e2f8", "#f6f2fd"], amb: [["#ffffff", 0.8], ["#c4b5fd", 0.5], ["#f0abfc", 0.32]], glow: [["#a78bfa", 0.2], ["#f0abfc", 0.14]] },
  { id: "blush-glass", label: "Blush Glass", note: "Rose-tinted glass", group: "Light Glass", scheme: "light", glass: true, accent: "#ff375f",
    bg: ["#fdf1f3", "#f9e3ea", "#fef5f6"], amb: [["#ffffff", 0.8], ["#fda4af", 0.45], ["#fbcfe8", 0.35]], glow: [["#fb7185", 0.18], ["#f9a8d4", 0.14]] },
  { id: "mint-glass", label: "Mint Glass", note: "Fresh green frost", group: "Light Glass", scheme: "light", glass: true, accent: "#0ea472",
    bg: ["#eef8f3", "#e1f2ea", "#f3faf6"], amb: [["#ffffff", 0.8], ["#6ee7b7", 0.42], ["#a7f3d0", 0.32]], glow: [["#34d399", 0.18], ["#5eead4", 0.12]] },
  { id: "peach-glass", label: "Peach Glass", note: "Warm apricot frost", group: "Light Glass", scheme: "light", glass: true, accent: "#f97316",
    bg: ["#fdf4ec", "#fbe7d7", "#fef7f0"], amb: [["#ffffff", 0.8], ["#fdba74", 0.45], ["#fecdd3", 0.3]], glow: [["#fb923c", 0.2], ["#fda4af", 0.12]] },
  // ── light gradients ───────────────────────────────────────────────────
  { id: "daylight-gradient", label: "Daylight Gradient", note: "Warm sunrise wash", group: "Light Gradients", scheme: "light", glass: false, accent: "#f47521",
    bg: ["#fff3e8", "#e9f0ff", "#fff0f5"], amb: [["#ffd6b0", 0.6], ["#b7d2ff", 0.55], ["#ffc7dd", 0.45]], glow: [["#ffb680", 0.26], ["#9ec1ff", 0.24]] },
  { id: "fog", label: "Fog", note: "Neutral silver mist", group: "Light Gradients", scheme: "light", glass: false, accent: "#f47521",
    bg: ["#f4f4f6", "#e8e8ed", "#f6f6f8"], amb: [["#ffffff", 0.8], ["#cfd0d8", 0.55], ["#e5e5ea", 0.5]], glow: [["#c7c7cc", 0.28], ["#aeaeb5", 0.22]] },
  { id: "glacier", label: "Glacier", note: "Icy pastel wash", group: "Light Gradients", scheme: "light", glass: false, accent: "#0284c7",
    bg: ["#eef7fd", "#dfeef9", "#f2f9fd"], amb: [["#ffffff", 0.8], ["#bae6fd", 0.5], ["#c7d2fe", 0.3]], glow: [["#7dd3fc", 0.22], ["#a5b4fc", 0.14]] },
];

const schemeTokens = (theme) => {
  const dark = theme.scheme === "dark";
  const glass = theme.glass;
  const accent = theme.accent;
  const accentFg = dark ? (theme.accentFg || "#1b1008") : (theme.accentFg || "#ffffff");
  const lines = [];
  lines.push(`  color-scheme: ${dark ? "dark" : "light"};`);
  lines.push(`  --accent-rgb: ${rgb(accent)};`);
  lines.push(`  --orange: ${accent};`);
  lines.push(`  --orange-hover: ${dark ? lighten(accent, 0.14) : lighten(accent, 0.08)};`);
  lines.push(`  --orange-press: ${darken(accent, 0.14)};`);
  lines.push(`  --orange-soft: rgba(${hexToRgb(accent).join(", ")}, 0.16);`);
  lines.push(`  --accent-fg: ${accentFg};`);
  lines.push(`  --accent-bright: ${dark ? lighten(accent, 0.32) : darken(accent, 0.12)};`);
  lines.push(`  --bg: ${theme.bg[1]};`);
  lines.push(`  --bg-deep: ${theme.bg[2]};`);
  lines.push(`  --bg-top: ${theme.bg[0]};`);
  lines.push(`  --bg-mid: ${theme.bg[1]};`);
  lines.push(`  --bg-bottom: ${theme.bg[2]};`);
  theme.amb.forEach(([hex, a], i) => lines.push(`  --amb-${i + 1}: ${rgba(hex, a)};`));
  theme.glow.forEach(([hex, a], i) => lines.push(`  --amb-glow${i === 0 ? "" : "-2"}: ${rgba(hex, a)};`));

  if (dark) {
    lines.push(`  --tint: 255 255 255;`);
    if (glass) {
      const base = theme.id === "black-glass" ? [10, 10, 12] : [28, 28, 32];
      lines.push(`  --surface: rgb(${base.join(", ")});`);
      lines.push(`  --surface-2: rgb(${base.map((v) => v + 10).join(", ")});`);
      lines.push(`  --surface-3: rgb(${base.map((v) => v + 18).join(", ")});`);
      lines.push(`  --elevated: rgb(${base.map((v) => v + 28).join(", ")});`);
      lines.push(`  --panel: rgba(${base.join(", ")}, 0.5);`);
      lines.push(`  --panel-2: rgba(${base.map((v) => v + 16).join(", ")}, 0.56);`);
      lines.push(`  --field-bg: rgba(255, 255, 255, 0.07);`);
      lines.push(`  --field-bg-focus: rgba(255, 255, 255, 0.11);`);
      lines.push(`  --glass-bg: linear-gradient(155deg, rgba(255, 255, 255, 0.13), rgba(255, 255, 255, 0.04) 55%, rgba(255, 255, 255, 0.07));`);
      lines.push(`  --glass-border: 1px solid rgba(255, 255, 255, 0.17);`);
      lines.push(`  --glass-blur: 34px;`);
      lines.push(`  --glass-sat: 180%;`);
      lines.push(`  --glass-shadow: 0 22px 54px rgba(0, 0, 0, 0.42);`);
      lines.push(`  --glass-highlight: inset 0 1px 0 rgba(255, 255, 255, 0.18);`);
      lines.push(`  --topbar-bg: linear-gradient(180deg, rgba(255, 255, 255, 0.12), rgba(255, 255, 255, 0.055));`);
      lines.push(`  --chip-bg: linear-gradient(180deg, rgba(255, 255, 255, 0.13), rgba(255, 255, 255, 0.055));`);
      lines.push(`  --chip-hover-bg: rgba(255, 255, 255, 0.14);`);
    } else {
      lines.push(`  --surface: #1c1c1f;`);
      lines.push(`  --surface-2: #262629;`);
      lines.push(`  --surface-3: #2f2f33;`);
      lines.push(`  --elevated: #3a3a3e;`);
      lines.push(`  --panel: rgba(28, 28, 31, 0.72);`);
      lines.push(`  --panel-2: rgba(44, 44, 48, 0.78);`);
      lines.push(`  --field-bg: rgba(0, 0, 0, 0.3);`);
      lines.push(`  --field-bg-focus: rgba(0, 0, 0, 0.42);`);
      lines.push(`  --glass-bg: linear-gradient(155deg, rgba(255, 255, 255, 0.085), rgba(255, 255, 255, 0.03));`);
      lines.push(`  --glass-border: 1px solid rgba(255, 255, 255, 0.1);`);
      lines.push(`  --glass-blur: 26px;`);
      lines.push(`  --glass-sat: 160%;`);
      lines.push(`  --glass-shadow: 0 16px 44px rgba(0, 0, 0, 0.32);`);
      lines.push(`  --glass-highlight: inset 0 1px 0 rgba(255, 255, 255, 0.08);`);
      lines.push(`  --topbar-bg: linear-gradient(180deg, rgba(44, 44, 48, 0.72), rgba(26, 26, 29, 0.68));`);
      lines.push(`  --chip-bg: linear-gradient(180deg, rgba(255, 255, 255, 0.09), rgba(255, 255, 255, 0.04));`);
      lines.push(`  --chip-hover-bg: rgba(255, 255, 255, 0.1);`);
    }
    lines.push(`  --text: #f5f5f7;`);
    lines.push(`  --text-strong: #ffffff;`);
    lines.push(`  --text-2: #d4d4d9;`);
    lines.push(`  --text-dim: #a1a1a6;`);
    lines.push(`  --text-faint: #75757c;`);
    lines.push(`  --border: rgba(255, 255, 255, 0.11);`);
    lines.push(`  --border-strong: rgba(255, 255, 255, 0.2);`);
    lines.push(`  --border-soft: rgba(255, 255, 255, 0.07);`);
    lines.push(`  --gold: #ffd60a;`);
    lines.push(`  --success: #30d158;`);
    lines.push(`  --success-text: #8df0a6;`);
    lines.push(`  --error: #ff453a;`);
    lines.push(`  --danger-text: #ff7b70;`);
    lines.push(`  --info: #8ab4ff;`);
    lines.push(`  --overlay: rgba(0, 0, 0, 0.72);`);
    lines.push(`  --shadow: 0 26px 70px rgba(0, 0, 0, 0.55), 0 2px 6px rgba(0, 0, 0, 0.3);`);
    lines.push(`  --shadow-soft: 0 10px 30px rgba(0, 0, 0, 0.4);`);
  } else {
    const glassWeights = glass
      ? { bg: ["255, 255, 255", 0.74, 0.46, 0.6], border: "rgba(255, 255, 255, 0.7)", blur: "30px", sat: "180%", shadow: "0 20px 50px rgba(31, 41, 55, 0.14)" }
      : null;
    lines.push(`  --tint: 0 0 0;`);
    lines.push(`  --surface: #ffffff;`);
    lines.push(`  --surface-2: #f2f2f5;`);
    lines.push(`  --surface-3: #e8e8ed;`);
    lines.push(`  --elevated: #ffffff;`);
    lines.push(`  --panel: rgba(255, 255, 255, ${glass ? 0.62 : 0.86});`);
    lines.push(`  --panel-2: rgba(242, 242, 247, ${glass ? 0.7 : 0.9});`);
    lines.push(`  --field-bg: ${glass ? "rgba(255, 255, 255, 0.55)" : "#ffffff"};`);
    lines.push(`  --field-bg-focus: ${glass ? "rgba(255, 255, 255, 0.82)" : "#ffffff"};`);
    lines.push(`  --glass-bg: ${glass ? `linear-gradient(155deg, rgba(255, 255, 255, 0.78), rgba(255, 255, 255, 0.46) 55%, rgba(255, 255, 255, 0.6))` : `linear-gradient(155deg, #ffffff, #fbfbfd)`};`);
    lines.push(`  --glass-border: ${glass ? "1px solid rgba(255, 255, 255, 0.78)" : "1px solid rgba(0, 0, 0, 0.08)"};`);
    lines.push(`  --glass-blur: ${glass ? glassWeights.blur : "18px"};`);
    lines.push(`  --glass-sat: ${glass ? glassWeights.sat : "140%"};`);
    lines.push(`  --glass-shadow: ${glass ? glassWeights.shadow : "0 10px 30px rgba(0, 0, 0, 0.08)"};`);
    lines.push(`  --glass-highlight: inset 0 1px 0 rgba(255, 255, 255, ${glass ? 0.9 : 0.7});`);
    lines.push(`  --topbar-bg: ${glass ? "linear-gradient(180deg, rgba(255, 255, 255, 0.74), rgba(255, 255, 255, 0.5))" : "linear-gradient(180deg, rgba(255, 255, 255, 0.9), rgba(250, 250, 252, 0.84))"};`);
    lines.push(`  --chip-bg: linear-gradient(180deg, #ffffff, #f2f2f5);`);
    lines.push(`  --chip-hover-bg: #ececf0;`);
    lines.push(`  --text: #1d1d1f;`);
    lines.push(`  --text-strong: #111113;`);
    lines.push(`  --text-2: #3a3a3c;`);
    lines.push(`  --text-dim: #636366;`);
    lines.push(`  --text-faint: #86868b;`);
    lines.push(`  --border: rgba(0, 0, 0, 0.1);`);
    lines.push(`  --border-strong: rgba(0, 0, 0, 0.2);`);
    lines.push(`  --border-soft: rgba(0, 0, 0, 0.06);`);
    lines.push(`  --gold: #b45309;`);
    lines.push(`  --success: #248a3d;`);
    lines.push(`  --success-text: #15803d;`);
    lines.push(`  --error: #d70015;`);
    lines.push(`  --danger-text: #b91c1c;`);
    lines.push(`  --info: #0060df;`);
    lines.push(`  --overlay: rgba(20, 20, 22, 0.5);`);
    lines.push(`  --shadow: 0 24px 60px rgba(0, 0, 0, 0.16), 0 2px 6px rgba(0, 0, 0, 0.08);`);
    lines.push(`  --shadow-soft: 0 10px 28px rgba(0, 0, 0, 0.12);`);
  }
  return lines.join("\n");
};

const cssHeader = `/* SSA Desktop — generated by scripts/build-themes.mjs. Do not edit by hand. */
`;
const cssRules = THEMES.map((theme) => `html[data-theme="${theme.id}"] {\n${schemeTokens(theme)}\n}`).join("\n\n");
writeFileSync(resolve(ui, "css", "themes.css"), `${cssHeader}${cssRules}\n`);

const jsHeader = `/* SSA Desktop — generated by scripts/build-themes.mjs. Do not edit by hand. */\n`;
const themeData = THEMES.map((theme) => ({
  id: theme.id,
  label: theme.label,
  note: theme.note,
  group: theme.group,
  scheme: theme.scheme,
  glass: theme.glass,
  accent: theme.accent,
  bg: theme.bg,
  glow: theme.glow.map(([hex, a]) => [hex, Math.min(1, a * 2.4)]),
}));
const js =
  jsHeader +
  `window.SSA_THEME_GROUPS = ${JSON.stringify([...new Set(THEMES.map((t) => t.group))])};\n` +
  `window.SSA_THEMES = ${JSON.stringify(themeData, null, 2)};\n`;
writeFileSync(resolve(ui, "js", "themes.js"), js);

console.log(`wrote themes.css (${cssRules.length} B) and themes.js (${js.length} B), ${THEMES.length} themes`);
