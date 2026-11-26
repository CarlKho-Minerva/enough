// core.js: the stopping rule and the replay, shared by the page and by the node tests.
// The same rule is implemented in prep.py (run()); test_core.mjs checks the two agree.
(function (root) {
  "use strict";

  // Robbins' normal-mixture boundary for a sum of n unit-variance steps, two-sided, level alpha.
  // Howard, Ramdas, McAuliffe, Sekhon (2021), eq. 14.
  function boundary(n, rule) {
    return Math.sqrt((n + rule.rho) * Math.log((n + rule.rho) / (rule.rho * rule.alpha * rule.alpha)));
  }

  // Small seeded generator (mulberry32) so a reshuffle can be replayed.
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function digits(str) {
    const out = new Array(str.length);
    for (let i = 0; i < str.length; i++) out[i] = str.charCodeAt(i) - 48;
    return out;
  }

  function shuffled(list, seed) {
    const out = list.slice();
    if (!seed) return out; // seed 0 keeps the order stored in the data file
    const r = rng(seed);
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      const t = out[i];
      out[i] = out[j];
      out[j] = t;
    }
    return out;
  }

  // The two rating streams for a pair. A voice against itself splits its own ratings in two halves.
  function streams(replay, a, b, seed) {
    if (a === b) {
      const all = shuffled(digits(replay[a]), seed ? seed * 7919 + a : 0);
      const ra = [], rb = [];
      for (let i = 0; i + 1 < all.length; i += 2) {
        ra.push(all[i]);
        rb.push(all[i + 1]);
      }
      return { ra, rb };
    }
    return {
      ra: shuffled(digits(replay[a]), seed ? seed * 7919 + a : 0),
      rb: shuffled(digits(replay[b]), seed ? seed * 104729 + b : 0),
    };
  }

  // Replay two streams one rating each at a time. Returns every running quantity the page draws.
  function run(ra, rb, rule) {
    const N = Math.min(ra.length, rb.length);
    const ma = new Float64Array(N), mb = new Float64Array(N), diff = new Float64Array(N), rad = new Float64Array(N);
    const naive = new Uint8Array(N);
    let sa = 0, sb = 0, qa = 0, qb = 0, stop = 0, sign = 0, firstNaive = 0;
    for (let i = 0; i < N; i++) {
      const n = i + 1;
      sa += ra[i]; sb += rb[i]; qa += ra[i] * ra[i]; qb += rb[i] * rb[i];
      const A = sa / n, B = sb / n;
      const sig = Math.sqrt(Math.max(qa / n - A * A + qb / n - B * B, rule.var_floor));
      const d = A - B;
      const r = (sig * boundary(n, rule)) / n;
      ma[i] = A; mb[i] = B; diff[i] = d; rad[i] = r;
      if (n >= rule.min_look && Math.abs(d) >= (1.959964 * sig) / Math.sqrt(n)) {
        naive[i] = 1;
        if (!firstNaive) firstNaive = n;
      }
      if (!stop && n >= rule.min_look && Math.abs(d) >= r) {
        stop = n;
        sign = d > 0 ? 1 : -1;
      }
    }
    return { N, ma, mb, diff, rad, naive, stop, sign, firstNaive };
  }

  // Ratings per voice for an 80% chance that an ordinary two-sided 5% test tells two voices apart.
  function n80(va, vb) {
    const gap = Math.abs(va.mean - vb.mean);
    if (gap === 0) return Infinity;
    const z = 1.959964 + 0.841621;
    return Math.max(2, (z * z * (va.sd * va.sd + vb.sd * vb.sd)) / (gap * gap));
  }

  const api = { boundary, rng, digits, shuffled, streams, run, n80 };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Core = api;
})(typeof window !== "undefined" ? window : globalThis);
