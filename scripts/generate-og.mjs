#!/usr/bin/env node
/**
 * Render public/og.png (1200×630) from scripts/og-card.html via headless Chrome.
 * Uses the app palette, Fraunces/Outfit, and the Arcium logomark paths from public/arcium-logomark.svg.
 */
import { spawnSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const html = path.join(root, "scripts", "og-card.html");
const out = path.join(root, "public", "og.png");
const chrome =
  process.env.CHROME ||
  ["google-chrome", "chromium", "chromium-browser"].find((bin) => {
    const r = spawnSync("which", [bin], { encoding: "utf8" });
    return r.status === 0;
  });

if (!chrome) {
  console.error("Need google-chrome or chromium (or set CHROME=).");
  process.exit(1);
}

const result = spawnSync(
  chrome,
  [
    "--headless=new",
    "--disable-gpu",
    "--hide-scrollbars",
    "--no-sandbox",
    "--disable-dev-shm-usage",
    "--force-device-scale-factor=1",
    "--virtual-time-budget=8000",
    "--window-size=1200,630",
    `--screenshot=${out}`,
    `file://${html}`,
  ],
  { stdio: "inherit", timeout: 20_000, killSignal: "SIGKILL" },
);

if (result.error && result.error.code !== "ETIMEDOUT") {
  console.error(result.error);
  process.exit(1);
}
if (result.status !== 0 && result.status !== null && !existsSync(out)) {
  process.exit(result.status ?? 1);
}

if (!existsSync(out)) {
  console.error("og.png was not written");
  process.exit(1);
}

const bytes = statSync(out).size;
const kb = bytes / 1024;
if (kb > 100) {
  console.error(`og.png is ${kb.toFixed(1)} KB; keep under ~100 KB`);
  process.exit(1);
}
console.log(`Wrote ${out} (${kb.toFixed(1)} KB)`);
