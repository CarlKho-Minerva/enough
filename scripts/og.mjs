// og.mjs: renders the link preview (public/og.png, 1200 by 630 at 2x) from src/og.html and the data.
// Run: node scripts/og.mjs [host shown on the card]      Needs the same browser as test_page.mjs.
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const host = process.argv[2] || "enough.carlkho.com";
const kit = "/Users/carl/CODELocalProjects/lifeos/design/kit.py";
const data = fs.readFileSync(path.join(root, "data", "data.json"), "utf8");
const s = JSON.parse(data).summary;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "enough-og-"));
const src = path.join(tmp, "og.src.html"), out = path.join(tmp, "og.html");
fs.writeFileSync(src, fs.readFileSync(path.join(root, "src", "og.html"), "utf8")
  .replace("__RATINGS__", s.ratings.toLocaleString("en-US")).replace("__VOICES__", String(s.voices)).replace("__HOST__", host)
  .replace("__DATA__", () => data).replace("__CORE__", () => fs.readFileSync(path.join(root, "src", "core.js"), "utf8")));
try { execFileSync("python3", [kit, "inline", src, "-o", out]); }
catch (e) { fs.rmSync(tmp, { recursive: true, force: true }); console.error("og.mjs: the design kit could not inline the card: " + e.message); process.exit(2); }

function load() {
  for (const from of [process.env.PLAYWRIGHT_FROM, import.meta.url].filter(Boolean)) {
    for (const name of ["playwright", "playwright-core"]) {
      try { return createRequire(from)(name).chromium; } catch (e) { /* next */ }
    }
  }
  throw new Error("no playwright found; set PLAYWRIGHT_FROM");
}
function chrome() {
  if (process.env.CHROME) return process.env.CHROME;
  const cache = path.join(os.homedir(), "Library/Caches/ms-playwright");
  if (!fs.existsSync(cache)) return undefined;
  const shells = fs.readdirSync(cache).filter((d) => d.startsWith("chromium_headless_shell-")).sort();
  const shell = shells[shells.length - 1];
  return shell ? path.join(cache, shell, "chrome-headless-shell-mac-arm64", "chrome-headless-shell") : undefined;
}
let browser = null, code = 0;
try {
  browser = await load().launch({ headless: true, executablePath: chrome() });
  const page = await (await browser.newContext({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 2 })).newPage();
  const errs = [];
  page.on("pageerror", (e) => errs.push(String(e)));
  await page.goto(pathToFileURL(out).href);
  await page.evaluate(() => document.fonts.ready);
  const missing = await page.evaluate(() => document.documentElement.getAttribute("data-fonts-missing"));
  if (missing || errs.length) throw new Error(missing ? "fonts missing: " + missing : errs.join(" | "));
  const target = path.join(root, "public", "og.png");
  await page.screenshot({ path: target });
  console.log("wrote " + target + " (" + fs.statSync(target).size.toLocaleString("en-US") + " bytes)");
} catch (e) {
  console.error("og.mjs: " + e.message);
  code = 1;
} finally {
  if (browser) await browser.close();
  fs.rmSync(tmp, { recursive: true, force: true });   // the scratch copy goes whether or not the render worked
}
process.exit(code);
