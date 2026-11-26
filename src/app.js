// app.js: draws the four figures. Data in the dot material: one square is one datum, labels sit on the marks.
(function () {
  "use strict";
  try { start(); } catch (err) {
    // silence is the bug: say what failed where the figures should be
    document.querySelectorAll(".fig").forEach((el) => {
      const p = document.createElement("p");
      p.className = "empty err";
      p.textContent = "Could not draw this figure: " + (err && err.message ? err.message : err) + ".";
      el.replaceChildren(p);
    });
    throw err;
  }
  function start() {
  const D = JSON.parse(document.getElementById("data").textContent);
  const C = window.Core, V = D.voices, RULE = D.rule, SUM = D.summary, S = V.length;
  const BUDGET = SUM.ratings_per_voice_median;
  const T = { paper: "#f2f6ff", soft: "#a8b4c8", mute: "#737f93", glow: "#cfe2ff", fail: "#f0b8b0", warn: "#dbc895" };
  const HAIR = "rgba(180,200,230,.14)", TINT = "rgba(180,200,230,.07)", VOID = "#07070a";
  const glowA = (a) => "rgba(207,226,255," + a + ")";
  const MONO = '"JetBrains Mono", ui-monospace, monospace';
  const PIXEL = '"Geist Pixel Square", "JetBrains Mono", ui-monospace, monospace';
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  const TOUCH = window.matchMedia("(hover: none)").matches;
  const $ = (id) => document.getElementById(id);
  const MINUS = "−";
  const f2 = (x) => x.toFixed(2).replace("-", MINUS);
  const signed = (x) => (x >= 0 ? "+" : MINUS) + Math.abs(x).toFixed(2);
  const n0 = (x) => Math.round(x).toLocaleString("en-US");
  const pct = (p, d) => (p * 100).toFixed(d === undefined ? 1 : d) + "%";

  // ---------------------------------------------------------------- drawing surface
  function open(canvas, cssH) {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const cssW = canvas.clientWidth;
    canvas.style.height = cssH + "px";
    const w = Math.max(1, Math.round(cssW * dpr)), h = Math.max(1, Math.round(cssH * dpr));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const s = (v) => Math.round(v * dpr);
    const pen = {
      ctx, dpr, W: cssW, H: cssH,
      sq(x, y, size, color, alpha) {
        const k = Math.max(1, s(size));
        ctx.globalAlpha = alpha === undefined ? 1 : alpha;
        ctx.fillStyle = color;
        ctx.fillRect(s(x) - (k >> 1), s(y) - (k >> 1), k, k);
        ctx.globalAlpha = 1;
      },
      box(x, y, bw, bh, color, alpha) {
        ctx.globalAlpha = alpha === undefined ? 1 : alpha;
        ctx.fillStyle = color;
        ctx.fillRect(s(x), s(y), Math.max(1, s(x + bw) - s(x)), Math.max(1, s(y + bh) - s(y)));
        ctx.globalAlpha = 1;
      },
      frame(x, y, size, color) {
        const k = Math.max(3, s(size)), one = Math.max(1, s(1)), l = s(x) - (k >> 1), t = s(y) - (k >> 1);
        ctx.fillStyle = color;
        ctx.fillRect(l, t, k, one); ctx.fillRect(l, t + k - one, k, one);
        ctx.fillRect(l, t, one, k); ctx.fillRect(l + k - one, t, one, k);
      },
      hair(xa, xb, y) { pen.box(xa, y, xb - xa, 1, HAIR); },
      hdots(xa, xb, y, color, alpha, step) { for (let x = xa; x <= xb; x += step || 3) pen.sq(x, y, 1, color, alpha); },
      vdots(x, ya, yb, color, alpha, step) { for (let y = ya; y <= yb; y += step || 3) pen.sq(x, y, 1, color, alpha); },
      join(pts, color, alpha) {
        for (let k = 1; k < pts.length; k++) {
          const dx = pts[k][0] - pts[k - 1][0], dy = pts[k][1] - pts[k - 1][1];
          const m = Math.floor(Math.hypot(dx, dy) / 3);
          for (let j = 1; j < m; j++) pen.sq(pts[k - 1][0] + (dx * j) / m, pts[k - 1][1] + (dy * j) / m, 1, color, alpha);
        }
      },
      font(o) {
        const size = o.size || 11;
        ctx.font = "400 " + s(size) + "px " + (o.face || MONO);
        if ("letterSpacing" in ctx) ctx.letterSpacing = ((o.track || 0) * size * dpr).toFixed(2) + "px";
      },
      text(str, x, y, o) {
        o = o || {};
        pen.font(o);
        ctx.fillStyle = o.color || T.mute;
        ctx.textAlign = o.align || "left";
        ctx.textBaseline = o.base || "alphabetic";
        ctx.fillText(str, s(x), s(y));
      },
      width(str, o) { pen.font(o || {}); return ctx.measureText(str).width / dpr; },
    };
    return pen;
  }
  const label = (size) => ({ face: PIXEL, size: size || 11, track: 0.08 });
  const tick = { face: MONO, size: 11, track: 0.04 };

  // ---------------------------------------------------------------- state
  const PRESETS = { close: [129, 102], clear: [149, 59], best: [186, 185], same: [87, 87] };
  const state = { a: PRESETS.close[0], b: PRESETS.close[1], seed: 0, run: null, shown: 0, raf: 0, preset: "close",
                  hoverVoice: -1, hoverCell: null, hoverBudget: null, hoverListener: -1, band: "all", played: false };

  // every voice against itself in the stored order: how often does each test name a false winner
  const selfCheck = (function () {
    let naive = 0, rule = 0;
    for (let k = 0; k < S; k++) {
      const st = C.streams(D.replay, k, k, 0), r = C.run(st.ra, st.rb, RULE);
      if (r.firstNaive) naive++;
      if (r.stop) rule++;
    }
    return { naive, rule };
  })();

  function compute() {
    const st = C.streams(D.replay, state.a, state.b, state.seed);
    state.ra = st.ra; state.rb = st.rb;
    state.run = C.run(st.ra, st.rb, RULE);
  }

  // ---------------------------------------------------------------- figure 1a: the ruler of voices
  let ruler = null;
  function rulerLayout(W) {
    const x0 = 44, x1 = W - 10, pitch = W < 520 ? 4 : 5;
    const cols = Math.floor((x1 - x0) / pitch), stacks = new Array(cols + 1).fill(0), pos = [];
    for (let k = 0; k < S; k++) {
      const c = Math.round(((V[k].mean - 1) / 4) * cols);
      pos.push({ x: x0 + c * pitch, r: stacks[c]++ });
    }
    const top = 34, tall = Math.max.apply(null, stacks), base = top + tall * pitch;
    pos.forEach((p) => { p.y = base - p.r * pitch - 2; });
    return { x0, x1, pitch, pos, top, base, H: base + 38, cols };
  }
  function drawRuler() {
    const canvas = $("ruler");
    ruler = rulerLayout(canvas.clientWidth);
    const pen = open(canvas, ruler.H), L = ruler;
    pen.hair(L.x0 - 2, L.x1, L.base + 3);
    for (let m = 1; m <= 5; m++) {
      const x = L.x0 + ((m - 1) / 4) * L.cols * L.pitch;
      pen.sq(x, L.base + 6, 2, T.mute);
      pen.text(String(m), x, L.base + 22, Object.assign({ align: m === 5 ? "right" : m === 1 ? "left" : "center" }, tick));
    }
    pen.text("MEAN SCORE, 1 TO 5", L.x0 + (L.x1 - L.x0) / 2, L.base + 36, Object.assign({ align: "center" }, tick, { track: 0.1 }));
    for (let k = 0; k < S; k++) pen.sq(L.pos[k].x, L.pos[k].y, 3, T.mute);
    if (state.hoverVoice >= 0) pen.sq(L.pos[state.hoverVoice].x, L.pos[state.hoverVoice].y, 5, T.paper);
    const mark = (k, name, dx, align) => {
      const p = L.pos[k];
      pen.vdots(p.x, L.top - 14, p.y - 4, T.glow, 0.7, 3);
      pen.sq(p.x, p.y, 5, T.glow);
      pen.text(name, p.x + dx, L.top - 20, { face: PIXEL, size: 13, track: 0.04, color: T.glow, align });
    };
    if (state.a === state.b) mark(state.a, "A B", 0, "center");
    else {
      const close = Math.abs(L.pos[state.a].x - L.pos[state.b].x) < 16, aLeft = L.pos[state.a].x <= L.pos[state.b].x;
      mark(state.a, "A", close ? (aLeft ? -3 : 3) : 0, close ? (aLeft ? "right" : "left") : "center");
      mark(state.b, "B", close ? (aLeft ? 3 : -3) : 0, close ? (aLeft ? "left" : "right") : "center");
    }
  }
  function nearestVoice(mx, my, reach) {
    let best = -1, bd = (reach || 18) * (reach || 18);
    for (let k = 0; k < S; k++) {
      const dx = ruler.pos[k].x - mx, dy = (ruler.pos[k].y - my) * 0.6, d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = k; }
    }
    return best;
  }
  function voiceLine(k) {
    return "Rank " + (k + 1) + " of " + S + ". Mean " + f2(V[k].mean) + " from " + V[k].n + " ratings. With all of them it still cannot be told from " +
      V[k].unres + " other voices.";
  }

  // ---------------------------------------------------------------- figure 1b: the replay
  function raceGeom(W) {
    const hP = 64, hD = W < 520 ? 132 : 164;
    const yA = 30, yB = yA + hP + 40, yD = yB + hP + 46, yN = yD + hD + 30, yX = yN + 16;
    return { x0: 44, x1: W - 10, hP, hD, yA, yB, yD, yN, yX, H: yX + 42 };
  }
  function drawRace() {
    const canvas = $("race"), R = state.run, N = R.N, shown = Math.min(state.shown, N);
    const G = raceGeom(canvas.clientWidth), pen = open(canvas, G.H), same = state.a === state.b;
    const X = (n) => G.x0 + ((n - 1) / (N - 1)) * (G.x1 - G.x0);
    const pitch = (G.x1 - G.x0) / (N - 1);
    const stopShown = R.stop && shown >= R.stop, narrow = pen.W < 520;

    // the two streams of clicks
    const stream = (y0, ratings, means, name, k, half) => {
      const Y = (r) => y0 + ((5 - r) / 4) * G.hP;
      pen.text(name, G.x0, y0 - 14, { face: PIXEL, size: 13, track: 0.04, color: T.paper });
      const sub = same ? half + " half of rank " + (k + 1) + "'s ratings"
        : narrow ? "rank " + (k + 1) + ", mean " + f2(V[k].mean)
        : "rank " + (k + 1) + " of " + S + ", mean " + f2(V[k].mean) + " over all " + V[k].n;
      pen.text(sub.toUpperCase(), G.x0 + 18, y0 - 14, Object.assign({}, tick, { track: 0.08 }));
      pen.text("5", G.x0 - 12, Y(5) + 4, Object.assign({ align: "right" }, tick));
      pen.text("1", G.x0 - 12, Y(1) + 4, Object.assign({ align: "right" }, tick));
      for (let i = 0; i < shown; i++) pen.sq(X(i + 1), Y(ratings[i]), 2, T.mute, stopShown && i >= R.stop ? 0.45 : 0.95);
      for (let i = 0; i < shown; i++) pen.sq(X(i + 1), Y(means[i]), 2, stopShown && i >= R.stop ? T.soft : T.paper);
      if (shown) pen.sq(X(shown), Y(means[shown - 1]), 3, T.glow);
    };
    stream(G.yA, state.ra, R.ma, "A", state.a, "first");
    stream(G.yB, state.rb, R.mb, "B", state.b, "second");

    // the difference and its band
    const last = R.diff[N - 1];
    const range = Math.min(4, Math.max(0.8, Math.ceil(Math.abs(last) * 1.7 * 2) / 2));
    const mid = G.yD + G.hD / 2, YD = (v) => mid - (Math.max(-range, Math.min(range, v)) / range) * (G.hD / 2);
    pen.text(narrow ? "A MINUS B, AND ITS BAND" : "A MINUS B, WITH THE BAND THAT IS SAFE TO WATCH", G.x0, G.yD - 12, Object.assign({}, tick, { track: 0.08 }));
    pen.text("+" + range.toFixed(1), G.x0 - 8, G.yD + 8, Object.assign({ align: "right" }, tick));
    pen.text("0", G.x0 - 12, mid + 4, Object.assign({ align: "right" }, tick));
    pen.text(MINUS + range.toFixed(1), G.x0 - 8, G.yD + G.hD, Object.assign({ align: "right" }, tick));
    for (let i = 0; i < shown; i++) {
      const hi = YD(R.diff[i] + R.rad[i]), lo = YD(R.diff[i] - R.rad[i]);
      pen.box(X(i + 1) - pitch / 2, hi, pitch, lo - hi, TINT);
      if (R.diff[i] + R.rad[i] < range) pen.sq(X(i + 1), hi, 1, T.mute, 0.9);
      if (R.diff[i] - R.rad[i] > -range) pen.sq(X(i + 1), lo, 1, T.mute, 0.9);
    }
    pen.hair(G.x0, G.x1, mid);
    for (let i = 0; i < shown; i++) pen.sq(X(i + 1), YD(R.diff[i]), 2, stopShown && i >= R.stop ? T.mute : T.soft);
    if (shown && !stopShown) pen.sq(X(shown), YD(R.diff[shown - 1]), 3, T.glow);

    // an ordinary test, looked at after every rating
    pen.text(narrow ? "ORDINARY TEST SAYS SIGNIFICANT" : "AN ORDINARY TEST SAYS SIGNIFICANT HERE", G.x0, G.yN - 8, Object.assign({}, tick, { track: 0.08 }));
    for (let i = 0; i < shown; i++) if (R.naive[i]) pen.sq(X(i + 1), G.yN + 2, 2, same ? T.warn : T.soft);

    // the stop
    if (stopShown) {
      const xs = X(R.stop), right = xs > G.x1 - 120;
      const ink = same ? T.fail : T.glow, word = same ? "FALSE ALARM AT " + R.stop : "SURE AT " + R.stop, wide = pen.width(word, label(12));
      [[G.yA - 4, G.yA + G.hP + 4], [G.yB - 4, G.yB + G.hP + 4], [G.yD, G.yD + G.hD]].forEach((seg) => pen.vdots(xs, seg[0], seg[1], ink, 0.9, 3));
      pen.sq(xs, YD(R.diff[R.stop - 1]), 5, ink);
      pen.box(right ? xs - 12 - wide : xs + 4, G.yD + 5, wide + 8, 16, VOID);
      pen.text(word, xs + (right ? -8 : 8), G.yD + 17, Object.assign(label(12), { color: ink, align: right ? "right" : "left" }));
    } else if (shown === N) {
      const word = same ? "QUIET AT " + N : "NOT SURE AT " + N, wide = pen.width(word, label(12));
      pen.box(G.x1 - wide - 6, G.yD + 5, wide + 6, 16, VOID);
      pen.text(word, G.x1 - 2, G.yD + 17, Object.assign(label(12), { color: same ? T.soft : T.warn, align: "right" }));
    }

    // axis
    const ticks = (N > 200 ? [1, 50, 100, 150, 200, 250, N] : [1, 50, 100, N]).filter((t, i, all) => pen.W > 520 || i % 2 === 0 || i === all.length - 1);
    pen.hair(G.x0, G.x1, G.yX);
    ticks.forEach((t) => {
      pen.sq(X(t), G.yX + 3, 2, T.mute);
      pen.text(String(t), X(t), G.yX + 20, Object.assign({ align: t === 1 ? "left" : t === N ? "right" : "center" }, tick));
    });
    pen.text(narrow ? "RATINGS PER VOICE" : "RATINGS PER VOICE, IN THE ORDER THEY ARRIVE", G.x0 + (G.x1 - G.x0) / 2, G.yX + 36, Object.assign({ align: "center" }, tick, { track: 0.1 }));

    // readouts and the sentence
    const i = Math.max(0, shown - 1);
    $("r-a").textContent = shown ? f2(R.ma[i]) : "0.00";
    $("r-b").textContent = shown ? f2(R.mb[i]) : "0.00";
    $("r-d").textContent = shown ? signed(R.diff[i]) : "0.00";
    $("r-d-label").textContent = shown >= RULE.min_look ? "A minus B, give or take " + R.rad[i].toFixed(2) : "A minus B, too early to say";
    $("r-n").textContent = String(shown);
    const st = $("race-st"), say = $("race-say");
    if (shown < N) {
      st.className = "st running"; st.textContent = "Listening";
      say.textContent = "";
      return;
    }
    let cls, word, line;
    if (same) {
      cls = R.stop ? "fail" : "ok";
      word = R.stop ? "False alarm at " + R.stop : "Quiet";
      line = "One voice, its ratings split into two halves of " + N + ", so any winner is a false alarm. " +
        (R.firstNaive ? "An ordinary test named one at rating " + R.firstNaive + ". " : "The ordinary test stayed quiet in this order. ") +
        (R.stop ? "The rule fired too, at " + R.stop + ", which it is allowed to do 5% of the time. " : "The rule did not. ") +
        "In the stored order the ordinary test does this for " + selfCheck.naive + " of the " + S + " voices and the rule for " + selfCheck.rule + ".";
    } else if (R.stop) {
      cls = "ok"; word = "Sure at " + R.stop;
      line = "Voice " + (R.sign > 0 ? "A" : "B") + " scores higher, and the rule knew after " + R.stop + " ratings each. The other " + (N - R.stop) +
        " each changed nothing. " + (R.firstNaive && R.firstNaive < R.stop ? "An ordinary test first said significant at " + R.firstNaive +
        ". Acting on that first look is what produces false winners." : "");
    } else {
      const need = C.n80(V[state.a], V[state.b]);
      cls = "warn"; word = "Not sure at " + N;
      line = "All " + N + " ratings each and the band still covers zero. The true gap is " + Math.abs(V[state.a].mean - V[state.b].mean).toFixed(2) +
        ", and an ordinary test would need about " + n0(need) + " ratings per voice. " +
        (R.firstNaive ? "An ordinary test flashed significant as early as rating " + R.firstNaive + "." : "");
    }
    st.className = "st " + cls; st.textContent = word;
    say.textContent = line;
    canvas.setAttribute("aria-label", "Replay of voice A (rank " + (state.a + 1) + ") against voice B (rank " + (state.b + 1) + "). " + word + ". " + line);
  }
  function play() {
    cancelAnimationFrame(state.raf);
    state.played = true;
    const N = state.run.N;
    if (reduce.matches) { state.shown = N; drawRace(); return; }
    let t0 = null;
    state.shown = 0;
    drawRace();                       // clear the last verdict now, not one frame later
    const step = (t) => {
      if (t0 === null) t0 = t;
      const u = Math.min(1, (t - t0) / 4200);
      state.shown = Math.max(1, Math.round(N * Math.pow(u, 1.5)));   // the first ratings arrive slowly; they carry the most
      drawRace();
      if (u < 1) state.raf = requestAnimationFrame(step);
    };
    state.raf = requestAnimationFrame(step);
  }
  function setPair(a, b, how) {
    state.a = a; state.b = b;
    state.preset = how && PRESETS[how] ? how : null;
    document.querySelectorAll("#presets [data-preset]").forEach((el) => el.setAttribute("aria-pressed", String(el.dataset.preset === state.preset)));
    compute();
    cancelAnimationFrame(state.raf);
    state.shown = state.run.N;
    drawRuler(); drawFog();
    if (how === "drag") drawRace(); else play();
  }

  // ---------------------------------------------------------------- figure 2: every pair
  const FOG = [
    { max: 8, color: glowA(0.07), text: "8 or fewer" },
    { max: 32, color: glowA(0.18), text: "9 to 32" },
    { max: 100, color: glowA(0.36), text: "33 to 100" },
    { max: BUDGET, color: glowA(0.62), text: "101 to " + BUDGET },
    { max: Infinity, color: T.paper, text: "More than " + BUDGET + ": the test cannot tell them apart" },
  ];
  const fogBin = (n) => { for (let k = 0; k < FOG.length; k++) if (n <= FOG[k].max) return k; return FOG.length - 1; };
  let fog = null, fogBase = null;
  function drawFog() {
    const canvas = $("fog"), host = canvas.closest(".split"), wide = window.matchMedia("(min-width: 861px)").matches;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const room = wide ? Math.min(580, host.clientWidth * 0.6) : host.clientWidth;
    const cellD = Math.max(1, Math.floor((room * dpr) / S)), side = (cellD * S) / dpr;
    canvas.style.width = side + "px";
    const pen = open(canvas, side + 40), ctx = pen.ctx;
    fog = { cell: cellD / dpr, side };
    if (!fogBase || fogBase.cellD !== cellD) {
      const off = document.createElement("canvas");
      off.width = off.height = cellD * S;
      const octx = off.getContext("2d");
      for (let i = 1; i < S; i++) {
        for (let j = 0; j < i; j++) {
          octx.fillStyle = FOG[fogBin(C.n80(V[i], V[j]))].color;
          octx.fillRect(i * cellD, (S - 1 - j) * cellD, cellD, cellD);
        }
      }
      fogBase = { cellD, off };
    }
    ctx.drawImage(fogBase.off, 0, 0);
    const at = (i, j) => [(i + 0.5) * fog.cell, (S - 1 - j + 0.5) * fog.cell];
    const endLabel = Object.assign({}, tick, { track: 0.1 });
    pen.text("WORST", 0, side - pen.width("WORST", endLabel) - 18, endLabel);
    pen.text("BEST", side - 30, 12, Object.assign({ align: "right" }, endLabel));
    [1, 50, 100, 150, S].forEach((r) => {
      const x = (r - 0.5) * fog.cell;
      pen.sq(x, side + 4, 2, T.mute);
      pen.text(String(r), x, side + 20, Object.assign({ align: r === 1 ? "left" : r === S ? "right" : "center" }, tick));
    });
    pen.text("VOICES BY RANK", side / 2, side + 36, Object.assign({ align: "center" }, tick, { track: 0.1 }));
    if (state.a !== state.b) {
      const p = at(Math.max(state.a, state.b), Math.min(state.a, state.b));
      pen.frame(p[0], p[1], 9, T.glow);
    }
    if (state.hoverCell) {
      const p = at(state.hoverCell[0], state.hoverCell[1]);
      pen.frame(p[0], p[1], 7, T.paper);
    }
  }
  function fogCell(e) {
    const r = $("fog").getBoundingClientRect(), i = Math.floor((e.clientX - r.left) / fog.cell), j = S - 1 - Math.floor((e.clientY - r.top) / fog.cell);
    return i >= 1 && i < S && j >= 0 && j < i ? [i, j] : null;
  }
  function fogLine(c) {
    const need = C.n80(V[c[0]], V[c[1]]);
    return "Rank " + (c[0] + 1) + " (mean " + f2(V[c[0]].mean) + ") against rank " + (c[1] + 1) + " (mean " + f2(V[c[1]].mean) + "). Gap " +
      (V[c[0]].mean - V[c[1]].mean).toFixed(2) + ". About " + n0(need) + " ratings per voice" + (need > BUDGET ? ", more than the test collected." : ".");
  }

  // ---------------------------------------------------------------- figure 3: fixed budget against stop when sure
  let budget = null;
  function drawBudget() {
    const canvas = $("budget"), c = D.curves[state.band], pen = open(canvas, canvas.clientWidth < 520 ? 280 : 320);
    const x0 = 44, x1 = pen.W - 14, y0 = 22, y1 = pen.H - 50, lo = Math.log(6), hi = Math.log(400);
    const X = (v) => x0 + ((Math.log(v) - lo) / (hi - lo)) * (x1 - x0), Y = (p) => y1 - p * (y1 - y0);
    [0, 0.25, 0.5, 0.75, 1].forEach((p) => {
      pen.hair(x0, x1, Y(p));
      pen.text(p * 100 + "%", x0 - 8, Y(p) + 4, Object.assign({ align: "right" }, tick));
    });
    pen.text("PAIRS CALLED CORRECTLY", x0, y0 - 10, Object.assign({}, tick, { track: 0.1 }));
    [6, 12, 24, 48, 96, 192, 400].forEach((v) => {
      pen.sq(X(v), y1 + 4, 2, T.mute);
      pen.text(String(v), X(v), y1 + 20, Object.assign({ align: v === 6 ? "left" : v === 400 ? "right" : "center" }, tick));
    });
    pen.text("RATINGS PER VOICE, AVERAGE SPENT", x0 + (x1 - x0) / 2, y1 + 38, Object.assign({ align: "center" }, tick, { track: 0.1 }));
    const fx = c.fixed.map((p) => [X(p.n), Y(p.ok)]), ad = c.adaptive.map((p) => [X(p.cost), Y(p.ok)]);
    pen.join(fx, T.mute, 0.8); pen.join(ad, T.glow, 0.8);
    fx.forEach((p) => pen.sq(p[0], p[1], 4, T.mute));
    ad.forEach((p) => pen.sq(p[0], p[1], 4, T.glow));
    // labels sit on the last mark of each series, on the side away from the other series
    const f = SUM.fair[state.band], adAbove = f.adaptive_ok >= f.fixed_ok_at_same_cost;
    const la = ad[ad.length - 1], lf = fx[fx.length - 1];
    pen.text("STOP WHEN SURE", la[0] + 4, la[1] + (adAbove ? -12 : 22), Object.assign(label(11), { color: T.glow, align: "right" }));
    pen.text("FIXED BUDGET", lf[0] + 2, lf[1] + (adAbove ? 22 : -12), Object.assign(label(11), { color: T.soft, align: "right" }));
    budget = { fx, ad, c };
    if (state.hoverBudget) {
      const h = state.hoverBudget, p = (h.kind === "fixed" ? fx : ad)[h.i];
      pen.frame(p[0], p[1], 10, T.paper);
    }
  }
  function budgetDefault() {
    const f = SUM.fair[state.band];
    let line = "With up to 400 allowed, stop when sure calls " + pct(f.adaptive_ok) + " of these pairs correctly and spends " + n0(f.adaptive_cost) +
      " ratings per voice on average. ";
    if (f.fixed_n_for_same_ok) {
      line += f.fixed_n_for_same_ok > f.adaptive_cost
        ? "A fixed budget needs " + n0(f.fixed_n_for_same_ok) + " for the same share."
        : "A fixed budget reaches the same share with " + n0(f.fixed_n_for_same_ok) + ", so stopping early costs more here.";
    }
    return line;
  }
  function budgetLine(h) {
    if (!h) return budgetDefault();
    if (h.kind === "fixed") {
      const p = budget.c.fixed[h.i];
      return "Fixed budget of " + p.n + " per voice: " + pct(p.ok) + " of pairs called correctly, " + pct(p.bad, 2) + " called the wrong way.";
    }
    const p = budget.c.adaptive[h.i];
    return "Stop when sure, up to " + p.cap + " allowed: spends " + p.cost.toFixed(1) + " per voice on average, " + pct(p.ok) +
      " of pairs called correctly, " + pct(p.bad, 2) + " the wrong way.";
  }
  function budgetTable() {
    const c = D.curves[state.band], rows = [];
    c.fixed.forEach((p, g) => {
      if ([8, 16, 32, 64, 128, 256, 400].indexOf(p.n) < 0) return;
      const a = c.adaptive[g];
      rows.push("<tr><td class=\"num\">" + p.n + "</td><td class=\"num\">" + pct(p.ok) + "</td><td class=\"num\">" + pct(a.ok) +
        "</td><td class=\"num\">" + a.cost.toFixed(1) + "</td></tr>");
    });
    $("budget-tbl").tBodies[0].innerHTML = rows.join("");
  }

  // ---------------------------------------------------------------- figure 4: the listeners
  const L = D.listeners;
  let crowd = null;
  function drawCrowd() {
    const canvas = $("crowd"), pen = open(canvas, canvas.clientWidth < 520 ? 300 : 360);
    const x0 = 44, x1 = pen.W - 14, y0 = 26, y1 = pen.H - 54, xa = -1.6, xb = 1.4, ya = -0.1, yb = 1;
    const X = (v) => x0 + ((v - xa) / (xb - xa)) * (x1 - x0), Y = (v) => y1 - ((v - ya) / (yb - ya)) * (y1 - y0);
    [0, 0.5, 1].forEach((v) => {
      pen.hair(x0, x1, Y(v));
      pen.text(v.toFixed(1), x0 - 8, Y(v) + 4, Object.assign({ align: "right" }, tick));
    });
    pen.vdots(X(0), y0, y1, T.mute, 0.6, 4);
    pen.text(pen.W < 520 ? "AGREEMENT WITH THE OTHERS" : "AGREEMENT WITH THE OTHER LISTENERS", x0, y0 - 12, Object.assign({}, tick, { track: 0.1 }));
    pen.text("MEDIAN " + SUM.agree_median.toFixed(2), x1, y0 - 12, Object.assign({ align: "right", color: T.soft }, tick, { track: 0.1 }));
    [-1.5, -1, -0.5, 0, 0.5, 1].forEach((v) => {
      pen.sq(X(v), y1 + 4, 2, T.mute);
      pen.text(v === 0 ? "0" : signed(v).replace(/0$/, "").replace(/\.$/, ""), X(v), y1 + 20, Object.assign({ align: "center" }, tick));
    });
    pen.text("STRICTER", x0, y1 + 38, Object.assign({}, tick, { track: 0.1 }));
    pen.text("MORE LENIENT", x1, y1 + 38, Object.assign({ align: "right" }, tick, { track: 0.1 }));
    if (pen.W > 520) pen.text("POINTS ABOVE OR BELOW THE OTHERS", X(0), y1 + 38, Object.assign({ align: "center" }, tick, { track: 0.1 }));
    const pts = L.map((l) => [X(l.lean), Y(l.agree)]);
    const cls = (l) => (l.chance ? 2 : l.agree < 0.4 ? 1 : 0);   // chance: agreement not significantly above zero
    L.forEach((l, k) => { if (cls(l) === 0) pen.sq(pts[k][0], pts[k][1], 3, T.soft, 0.9); });
    L.forEach((l, k) => { if (cls(l) === 1) pen.sq(pts[k][0], pts[k][1], 4, T.warn); });
    L.forEach((l, k) => { if (cls(l) === 2) pen.sq(pts[k][0], pts[k][1], 4, T.fail); });
    const bad = L.filter((l) => cls(l) === 2), odd = L.filter((l) => cls(l) === 1);
    if (bad.length) {
      const bx = Math.min.apply(null, bad.map((l) => X(l.lean)));
      pen.text(bad.length + " NO BETTER THAN CHANCE", bx - 12, Y(0) - 8, Object.assign(label(11), { color: T.fail, align: "right" }));
    }
    if (odd.length) pen.text(odd.length + " MORE BELOW 0.4", x0 + 4, Y(0.3) + 4, Object.assign(label(11), { color: T.warn }));

    crowd = { pts };
    if (state.hoverListener >= 0) pen.frame(pts[state.hoverListener][0], pts[state.hoverListener][1], 9, T.paper);
  }
  function listenerLine(k) {
    const l = L[k], words = ["ones", "twos", "threes", "fours", "fives"];
    return "This listener scored " + l.n + " clips, " + Math.abs(l.lean).toFixed(2) + " points " + (l.lean < 0 ? "below" : "above") +
      " the others on the same clips. Agreement " + f2(l.agree) + (l.chance ? ", which a random scorer could match" : "") + ". They gave " + l.hist.map((h, i) => h + " " + words[i]).join(", ") + ".";
  }

  // ---------------------------------------------------------------- wiring
  function drawAll() { drawRuler(); drawRace(); drawFog(); drawBudget(); drawCrowd(); }
  function timing() {
    const ms = (fn, n) => { const t = performance.now(); for (let k = 0; k < n; k++) fn(); return +((performance.now() - t) / n).toFixed(3); };
    fogBase = null;
    const fogFirst = ms(drawFog, 1);
    return { raceFrame: ms(drawRace, 50), fogFirst, fogHover: ms(drawFog, 50), ruler: ms(drawRuler, 50), budget: ms(drawBudget, 50), crowd: ms(drawCrowd, 50) };
  }

  function pointerXY(e, canvas) { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }

  (function wireRuler() {
    const canvas = $("ruler"), read = $("ruler-read"), rest = read.textContent;
    let drag = null;
    canvas.addEventListener("pointerdown", (e) => {
      const p = pointerXY(e, canvas), k = nearestVoice(p[0], p[1], 40);
      if (k < 0) return;
      drag = Math.abs(ruler.pos[k].x - ruler.pos[state.a].x) <= Math.abs(ruler.pos[k].x - ruler.pos[state.b].x) ? "a" : "b";
      canvas.setPointerCapture(e.pointerId);
      setPair(drag === "a" ? k : state.a, drag === "b" ? k : state.b, "drag");
      read.textContent = voiceLine(k);
    });
    canvas.addEventListener("pointermove", (e) => {
      const p = pointerXY(e, canvas), k = nearestVoice(p[0], p[1], drag ? 400 : 18);
      if (drag && k >= 0 && k !== state[drag]) setPair(drag === "a" ? k : state.a, drag === "b" ? k : state.b, "drag");
      if (k !== state.hoverVoice) { state.hoverVoice = drag ? -1 : k; drawRuler(); }
      read.textContent = k >= 0 ? voiceLine(k) : rest;
    });
    const end = () => { drag = null; };
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);
    canvas.addEventListener("pointerleave", () => { if (!drag) { state.hoverVoice = -1; drawRuler(); read.textContent = rest; } });
    canvas.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.preventDefault();
      const which = e.shiftKey ? "b" : "a", k = Math.max(0, Math.min(S - 1, state[which] + (e.key === "ArrowRight" ? 1 : -1)));
      setPair(which === "a" ? k : state.a, which === "b" ? k : state.b, "drag");
      read.textContent = "Voice " + which.toUpperCase() + ". " + voiceLine(k);
    });
  })();

  document.querySelectorAll("#presets [data-preset]").forEach((el) => {
    el.addEventListener("click", () => { const p = PRESETS[el.dataset.preset]; state.seed = 0; setPair(p[0], p[1], el.dataset.preset); });
  });
  $("replay-btn").addEventListener("click", play);
  $("shuffle-btn").addEventListener("click", () => { state.seed += 1; compute(); play(); });

  (function wireFog() {
    const canvas = $("fog"), read = $("fog-read");
    if (TOUCH) read.textContent = "Tap a cell to replay that pair above.";
    const rest = read.textContent;
    canvas.addEventListener("pointermove", (e) => {
      const c = fogCell(e);
      if (String(c) !== String(state.hoverCell)) { state.hoverCell = c; drawFog(); }
      read.textContent = c ? fogLine(c) : rest;
      canvas.style.cursor = c ? "pointer" : "default";
    });
    canvas.addEventListener("pointerleave", () => { state.hoverCell = null; drawFog(); read.textContent = rest; });
    canvas.addEventListener("click", (e) => {
      const c = fogCell(e);
      if (!c) return;
      state.seed = 0;
      setPair(c[0], c[1], "cell");
      $("replay").scrollIntoView({ behavior: reduce.matches ? "auto" : "smooth", block: "start" });
    });
  })();

  (function wireBudget() {
    const canvas = $("budget"), read = $("budget-read");
    const pick = (e) => {
      const p = pointerXY(e, canvas);
      let best = null, bd = 28 * 28;
      [["fixed", budget.fx], ["adaptive", budget.ad]].forEach((s) => s[1].forEach((q, i) => {
        const d = (q[0] - p[0]) * (q[0] - p[0]) + (q[1] - p[1]) * (q[1] - p[1]);
        if (d < bd) { bd = d; best = { kind: s[0], i }; }
      }));
      return best;
    };
    const over = (e) => {
      const h = pick(e);
      if (JSON.stringify(h) !== JSON.stringify(state.hoverBudget)) { state.hoverBudget = h; drawBudget(); }
      read.textContent = budgetLine(h);
    };
    canvas.addEventListener("pointermove", over);
    canvas.addEventListener("pointerdown", over);
    canvas.addEventListener("pointerleave", () => { if (TOUCH) return; state.hoverBudget = null; drawBudget(); read.textContent = budgetLine(null); });
    $("band").addEventListener("change", (e) => {
      state.band = e.target.value; state.hoverBudget = null;
      drawBudget(); budgetTable(); read.textContent = budgetLine(null);
    });
  })();

  (function wireCrowd() {
    const canvas = $("crowd"), read = $("crowd-read");
    if (TOUCH) read.textContent = "Tap a square to read one listener.";
    const rest = read.textContent;
    const over = (e) => {
      const p = pointerXY(e, canvas);
      let best = -1, bd = (TOUCH ? 26 : 16) * (TOUCH ? 26 : 16);
      crowd.pts.forEach((q, k) => { const d = (q[0] - p[0]) * (q[0] - p[0]) + (q[1] - p[1]) * (q[1] - p[1]); if (d < bd) { bd = d; best = k; } });
      if (best !== state.hoverListener) { state.hoverListener = best; drawCrowd(); }
      read.textContent = best >= 0 ? listenerLine(best) : rest;
    };
    canvas.addEventListener("pointermove", over);
    canvas.addEventListener("pointerdown", over);
    canvas.addEventListener("pointerleave", () => { if (TOUCH) return; state.hoverListener = -1; drawCrowd(); read.textContent = rest; });
  })();

  // the key for figure 2, from the same table the canvas uses
  $("fog-key").innerHTML = FOG.map(() => "<li><i></i><span></span></li>").join("");
  Array.prototype.forEach.call($("fog-key").children, (li, k) => {
    li.firstChild.style.background = FOG[k].color;
    li.lastChild.textContent = FOG[k].text;
  });

  compute();
  state.shown = state.run.N;
  budgetTable();
  $("budget-read").textContent = budgetLine(null);
  drawAll();
  (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).then(drawAll);

  // replay once, the first time the figure is on screen
  if ("IntersectionObserver" in window && !reduce.matches) {
    const io = new IntersectionObserver((entries) => {
      if (entries.some((en) => en.isIntersecting) && !state.played) { io.disconnect(); play(); }
    }, { threshold: 0.4 });
    io.observe($("race"));
  }
  let resizeTimer = 0, lastW = window.innerWidth;
  window.addEventListener("resize", () => {
    if (window.innerWidth === lastW) return;       // phones fire resize when the address bar hides
    lastW = window.innerWidth;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { cancelAnimationFrame(state.raf); state.shown = state.run.N; drawAll(); }, 120);
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && state.shown < state.run.N) { cancelAnimationFrame(state.raf); state.shown = state.run.N; drawRace(); }
  });
  window.__enough = { state, selfCheck, timing };   // for the page test
  }
})();
