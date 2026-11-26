// test_page.mjs: opens the built page in a headless browser and uses every control.
// Run: node test_page.mjs [url]     (default: the local build)   Exit 1 on any FAIL.
// Needs playwright or playwright-core; set PLAYWRIGHT_FROM to a package.json that has one, and
// CHROME to a browser binary, when they are not installed next to this file.
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const url = process.argv[2] || pathToFileURL(path.join(here, "public", "index.html")).href;
const shots = process.env.SHOTS || "";
function load() {
  for (const from of [process.env.PLAYWRIGHT_FROM, import.meta.url].filter(Boolean)) {
    for (const name of ["playwright", "playwright-core"]) {
      try { return createRequire(from)(name).chromium; } catch (e) { /* try the next one */ }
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

let bad = 0;
const rec = (ok, name, detail) => { if (!ok) bad++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ": " + detail : ""}`); };
const browser = await load().launch({ headless: true, executablePath: chrome() });

async function open(width, height, opts) {
  const ctx = await browser.newContext(Object.assign({ viewport: { width, height }, deviceScaleFactor: 2 }, opts || {}));
  const page = await ctx.newPage();
  const errs = [];
  page.on("pageerror", (e) => errs.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errs.push(m.text()));
  await page.goto(url);
  await page.evaluate(() => document.fonts.ready);
  return { ctx, page, errs };
}
const status = (page) => page.evaluate(() => document.getElementById("race-st").textContent);
const settled = (page) => page.waitForFunction(() => document.getElementById("race-st").textContent !== "Listening", null, { timeout: 9000 });
const st = (page) => page.evaluate(() => { const s = window.__enough.state; return { a: s.a, b: s.b, seed: s.seed, shown: s.shown, n: s.run.N, stop: s.run.stop }; });
const snap = async (page, sel, name) => { if (shots) await page.locator(sel).screenshot({ path: path.join(shots, name) }); };

{ // desktop, motion allowed
  const { ctx, page, errs } = await open(1440, 900);
  rec(!(await page.evaluate(() => document.documentElement.getAttribute("data-fonts-missing"))), "fonts loaded");
  rec((await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0, "no sideways scroll at 1440");
  const text = await page.evaluate(() => document.body.innerText);
  rec(!/[–—]/.test(text) && !/\{\{|undefined|NaN/.test(text), "no dashes, placeholders, undefined or NaN in the text");

  await page.locator("#race").scrollIntoViewIfNeeded();
  await page.waitForTimeout(1300);
  const mid = await st(page);
  rec(mid.shown > 0 && mid.shown < mid.n, "the replay plays by itself when it comes on screen", `at ${mid.shown} of ${mid.n}`);
  rec((await status(page)) === "Listening", "status says Listening while it plays");
  await snap(page, "#replay", "replay-mid.png");
  await settled(page);
  rec((await status(page)) === "Sure at 93", "close call ends Sure at 93", await status(page));
  await snap(page, "#replay", "replay-close.png");

  await page.click('[data-preset="best"]'); await settled(page);
  rec((await status(page)) === "Not sure at 304", "the best two are never told apart", await status(page));
  const need = /about ([\d,]+) ratings per voice/.exec(await page.textContent("#race-say"));
  rec(need && +need[1].replace(/,/g, "") > 304, "and the sentence says how many it would take", need && need[1]);
  await snap(page, "#replay", "replay-best.png");

  await page.click('[data-preset="same"]'); await settled(page);
  const same = await page.textContent("#race-say");
  rec((await status(page)) === "Quiet" && /named one at rating 42/.test(same) && /67 of the 187/.test(same), "same voice twice: ordinary test cries wolf, the rule stays quiet", (await status(page)));
  rec((await st(page)).n === 152, "the voice's ratings are split in two halves of 152");
  await snap(page, "#replay", "replay-same.png");

  await page.click('[data-preset="clear"]'); await settled(page);
  rec((await status(page)) === "Sure at 15", "clear gap ends Sure at 15", await status(page));
  rec((await page.getAttribute('[data-preset="clear"]', "aria-pressed")) === "true" && (await page.getAttribute('[data-preset="close"]', "aria-pressed")) === "false", "the chosen example is marked pressed");

  await page.click("#shuffle-btn"); await settled(page);
  const sh = await st(page);
  rec(sh.seed === 1 && sh.stop > 0, "reshuffle replays the same pair in a new order", `stop ${sh.stop}`);

  await page.focus("#ruler");
  const before = await st(page);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Shift+ArrowLeft");
  const after = await st(page);
  rec(after.a === before.a + 1 && after.b === before.b - 1, "arrow keys move A, Shift with arrows moves B");
  rec(after.shown === after.n, "a keyboard move draws the finished replay, with no animation");

  const box = await page.locator("#ruler").boundingBox();
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height - 45);
  rec(/^Rank \d+ of 187\. Mean/.test(await page.textContent("#ruler-read")), "hovering the ruler reads a voice");
  await page.mouse.down(); await page.mouse.move(box.x + box.width * 0.36, box.y + box.height - 45, { steps: 5 }); await page.mouse.up();
  const dragged = await st(page);
  rec(dragged.a !== after.a || dragged.b !== after.b, "dragging on the ruler moves the nearer voice", `A ${dragged.a + 1}, B ${dragged.b + 1}`);

  await page.locator("#fog").scrollIntoViewIfNeeded();
  const fog = await page.locator("#fog").boundingBox();
  const cell = (fog.height - 40) / 187;
  const cx = fog.x + 150.5 * cell, cy = fog.y + (186 - 140 + 0.5) * cell;       // column rank 151, row rank 141
  await page.mouse.move(cx, cy);
  rec(/^Rank 151 .* against rank 141 /.test(await page.textContent("#fog-read")), "hovering the triangle reads the pair", await page.textContent("#fog-read"));
  await page.mouse.move(fog.x + 20, fog.y + 20);
  rec(/^Hover a cell/.test(await page.textContent("#fog-read")), "the empty half of the triangle reads nothing");
  await page.mouse.click(cx, cy); await settled(page);
  const picked = await st(page);
  rec(picked.a === 150 && picked.b === 140, "clicking a cell replays that pair");
  await snap(page, "#pairs", "pairs.png");

  await page.selectOption("#band", "under_025");
  rec((await page.locator("#budget-tbl tbody tr").count()) === 7, "the table has its seven rows");
  rec(/costs more here/.test(await page.textContent("#budget-read")), "on the closest pairs the page says stopping early costs more");
  await snap(page, "#budget-section", "budget-close.png");
  await page.selectOption("#band", "all");
  rec(/needs 215 for the same share/.test(await page.textContent("#budget-read")), "on all pairs it says a fixed budget needs 215");
  // clicking a cell starts a smooth scroll up to the replay; let it finish, then bring the chart back before pointing at it
  await page.waitForTimeout(900);
  await page.locator("#budget").scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  const bud = await page.locator("#budget").boundingBox();
  const lastFixed = await page.evaluate(() => { const c = document.getElementById("budget"); return { w: c.clientWidth, h: c.clientHeight }; });
  await page.mouse.move(bud.x + lastFixed.w - 14, bud.y + 22 + (1 - 0.906) * (lastFixed.h - 50 - 22));   // the fixed-budget mark at 400
  rec(/^Fixed budget of 400/.test(await page.textContent("#budget-read")), "hovering a mark reads its numbers", await page.textContent("#budget-read"));
  await snap(page, "#budget-section", "budget-all.png");

  await page.locator("#crowd").scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  const crowd = await page.locator("#crowd").boundingBox();
  const hit = await page.evaluate(() => { const c = document.getElementById("crowd"); return c.clientWidth; });
  await page.mouse.move(crowd.x + crowd.width * 0.5, crowd.y + 110);
  let found = false;
  for (let dx = -60; dx <= 60 && !found; dx += 6) for (let dy = -30; dy <= 30 && !found; dy += 6) {
    await page.mouse.move(crowd.x + crowd.width * 0.55 + dx, crowd.y + 100 + dy);
    found = /^This listener scored 187 clips/.test(await page.textContent("#crowd-read"));
  }
  rec(found && hit > 0, "hovering a listener reads that listener");
  await snap(page, "#listeners", "listeners.png");
  const cost = await page.evaluate(() => window.__enough.timing());
  rec(cost.raceFrame < 8 && cost.fogHover < 8, "one frame of the replay and one hover on the triangle each draw in under 8 ms", JSON.stringify(cost));
  rec(errs.length === 0, "no script errors on desktop", errs.join(" | "));
  await ctx.close();
}

{ // phone, reduced motion
  const { ctx, page, errs } = await open(390, 844, { reducedMotion: "reduce", hasTouch: true, isMobile: true });
  rec((await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0, "no sideways scroll at 390");
  await page.locator("#race").scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  const s = await st(page);
  rec(s.shown === s.n && (await status(page)) === "Sure at 93", "reduced motion shows the finished replay at once");
  await page.tap('[data-preset="same"]');
  rec((await status(page)) === "Quiet", "the examples work by touch");
  rec(/^Tap a cell/.test(await page.textContent("#fog-read")), "touch screens are told to tap, not hover");
  await snap(page, "#replay", "phone-replay.png");
  await snap(page, "#listeners", "phone-listeners.png");
  await snap(page, "#budget-section", "phone-budget.png");
  rec(errs.length === 0, "no script errors on a phone", errs.join(" | "));
  await ctx.close();
}

await browser.close();
console.log(bad ? `${bad} FAILED` : "all passed");
process.exit(bad ? 1 : 0);
