// test_core.mjs: the page's stopping rule (src/core.js) against prep.py's, plus the pieces the replay leans on.
// Run: node --test test_core.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const C = require("./src/core.js");
const D = JSON.parse(fs.readFileSync(new URL("./data/data.json", import.meta.url), "utf8"));
const R = D.rule;

test("boundary matches the formula worked by hand", () => {
  // n = 6, rho = 12, alpha = 0.05: sqrt(18 * ln(18 / (12 * 0.0025))) = sqrt(18 * ln 600)
  assert.ok(Math.abs(C.boundary(6, R) - Math.sqrt(18 * Math.log(600))) < 1e-12);
  assert.ok(C.boundary(100, R) > C.boundary(50, R), "the boundary on the sum grows with n");
  assert.ok(C.boundary(100, R) / 100 < C.boundary(50, R) / 50, "the band on the mean shrinks with n");
});

test("the page replays every reference pair exactly as prep.py does", () => {
  assert.ok(D.reference.length >= 8);
  for (const ref of D.reference) {
    const st = C.streams(D.replay, ref.a, ref.b, 0), r = C.run(st.ra, st.rb, R);
    assert.equal(r.N, ref.n, `length for ${ref.a},${ref.b}`);
    assert.equal(r.stop, ref.stop, `stop for ${ref.a},${ref.b}`);
    assert.equal(r.firstNaive, ref.first_naive, `first naive flash for ${ref.a},${ref.b}`);
    assert.ok(Math.abs(r.diff[r.N - 1] - ref.last_diff) < 1e-5, `final difference for ${ref.a},${ref.b}`);
  }
});

test("an obvious gap stops at the first allowed look, identical streams never stop", () => {
  const fives = new Array(50).fill(5), ones = new Array(50).fill(1);
  const far = C.run(fives, ones, R);
  assert.equal(far.stop, R.min_look);
  assert.equal(far.sign, 1);
  assert.equal(C.run(ones, fives, R).sign, -1);
  const tie = C.run(fives, fives, R);
  assert.equal(tie.stop, 0);
  assert.equal(tie.firstNaive, 0);
});

test("no decision before the minimum look, however large the gap", () => {
  const r = C.run([5, 5, 5, 5, 5], [1, 1, 1, 1, 1], R);
  assert.equal(r.stop, 0);
});

test("a reshuffle is a permutation of the same real ratings, and seed 0 is the stored order", () => {
  const base = C.digits(D.replay[42]);
  assert.deepEqual(C.shuffled(base, 0), base);
  const mixed = C.shuffled(base, 7);
  assert.notDeepEqual(mixed, base);
  assert.deepEqual(mixed.slice().sort(), base.slice().sort());
  assert.deepEqual(C.shuffled(base, 7), mixed, "the same seed gives the same order");
});

test("a voice against itself uses two halves that share no rating", () => {
  const all = C.digits(D.replay[87]), st = C.streams(D.replay, 87, 87, 0);
  assert.equal(st.ra.length, Math.floor(all.length / 2));
  assert.equal(st.rb.length, Math.floor(all.length / 2));
  assert.deepEqual(st.ra.concat(st.rb).sort(), all.slice(0, st.ra.length * 2).sort());
});

test("every voice carries the ratings its numbers were computed from", () => {
  D.voices.forEach((v, k) => {
    const r = C.digits(D.replay[k]);
    assert.equal(r.length, v.n);
    assert.ok(r.every((x) => x >= 1 && x <= 5));
    assert.ok(Math.abs(r.reduce((s, x) => s + x, 0) / r.length - v.mean) < 0.001);
    if (k) assert.ok(v.mean >= D.voices[k - 1].mean, "voices are sorted by mean");
  });
});

test("ratings needed for a pair: the formula, its symmetry, and a tie", () => {
  const a = { mean: 3, sd: 1 }, b = { mean: 3.5, sd: 1 };
  assert.ok(Math.abs(C.n80(a, b) - ((1.959964 + 0.841621) ** 2 * 2) / 0.25) < 1e-9);
  assert.equal(C.n80(a, b), C.n80(b, a));
  assert.equal(C.n80(a, a), Infinity);
});

test("the copy's headline numbers are the ones in the data", () => {
  const s = D.summary;
  assert.equal(s.ratings, 56848);
  assert.equal(s.voices, 187);
  assert.equal(s.listeners, 304);
  assert.ok(s.once_each);
  assert.ok(s.null_false_alarm_adaptive <= 0.05, "the rule keeps its promised error rate");
  assert.ok(s.null_false_alarm_peeking > 0.3, "peeking is as bad as the page says");
});
