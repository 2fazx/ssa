// Builds dist/SSA.exe from desktop/ (Tauri 2 + Rust). Needs Rust stable with a
// Windows target toolchain on PATH. Node is only used to run this script and
// hash the result; the app itself has no Node or server runtime dependency.
//   node desktop/scripts/build-exe.mjs             # release build, copy, SHA-256
//   node desktop/scripts/build-exe.mjs --offline   # extra flags pass to cargo
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..", "..");
const tauriDir = join(repoRoot, "desktop", "src-tauri");
const distDir = join(repoRoot, "dist");
const extra = process.argv.slice(2);

const run = spawnSync("cargo", ["build", "--release", ...extra], {
  cwd: tauriDir,
  stdio: "inherit",
  shell: process.platform === "win32",
});
if (run.error) {
  console.error(`cargo not found: ${run.error.message}`);
  process.exit(1);
}
if (run.status !== 0) process.exit(run.status ?? 1);

const built = join(tauriDir, "target", "release", "ssa.exe");
if (!existsSync(built)) {
  console.error(`expected binary missing: ${built}`);
  process.exit(1);
}
mkdirSync(distDir, { recursive: true });
const out = join(distDir, "SSA.exe");
copyFileSync(built, out);
const bytes = readFileSync(out);
const sha = createHash("sha256").update(bytes).digest("hex");
console.log(`dist/SSA.exe  ${bytes.length.toLocaleString("en-US")} bytes  sha256 ${sha}`);
