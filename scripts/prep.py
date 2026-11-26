#!/usr/bin/env python3
"""Turn the BVCC listening-test ratings into the small JSON the page draws.

Input : the DATA/sets folder of the VoiceMOS Challenge 2022 main track (BVCC),
        https://zenodo.org/records/6572573 (ratings are BSD 3-Clause).
Output: data.json (everything the page needs) and summary.json (the numbers quoted in the copy).

Run:  python3 -I prep.py <path to DATA/sets> <out dir>

Every number on the page comes from this file. Nothing is typed in by hand.
"""
import json
import math
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np

SEED = 20261126
ALPHA = 0.05          # error the stopping rule is allowed
RHO = 12.0            # mixture width of the always-valid boundary (tuned for tests that end in tens of ratings)
MIN_LOOK = 6          # no decision before this many ratings per voice
CAP = 400             # most ratings per voice a simulated test may spend
REPS = 120            # simulated tests per pair
GRID = [6, 8, 12, 16, 24, 32, 48, 64, 96, 128, 192, 256, 400]


def load(sets: Path):
    rows = []
    for name in ("TRAINSET", "DEVSET", "TESTSET"):
        for line in (sets / name).read_text().splitlines():
            parts = line.strip().split(",")
            if len(parts) < 5 or not parts[2].isdigit():
                continue
            sys_id, utt, rating, _ignore, info = parts[0], parts[1], int(parts[2]), parts[3], parts[4]
            # info = {}_AGERANGE_LISTENERID_GENDER_[ignore]_[ignore]_HEARINGIMPAIRMENT
            bits = info.split("_")
            listener = bits[2] if len(bits) > 2 else info
            rows.append((sys_id, utt, rating, listener))
    return rows


def boundary(n):
    """Robbins' normal-mixture boundary for a sum of n unit-variance steps (two-sided, level ALPHA).
    Howard, Ramdas, McAuliffe, Sekhon (2021), eq. 14."""
    return np.sqrt((n + RHO) * np.log((n + RHO) / (RHO * ALPHA * ALPHA)))


def main():
    sets, out = Path(sys.argv[1]), Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(SEED)
    rows = load(sets)
    n_ratings = len(rows)

    by_sys = defaultdict(list)
    by_utt = defaultdict(list)
    by_listener = defaultdict(list)
    for i, (s, u, r, l) in enumerate(rows):
        by_sys[s].append(i)
        by_utt[u].append(i)
        by_listener[l].append(i)
    ratings = np.array([r[2] for r in rows], dtype=float)

    # ---------- listeners: leniency and agreement, each against the other people who heard the same clip
    loo = np.full(n_ratings, np.nan)
    for u, idx in by_utt.items():
        if len(idx) < 2:
            continue
        tot = ratings[idx].sum()
        for i in idx:
            loo[i] = (tot - ratings[i]) / (len(idx) - 1)
    listeners = []
    lid = {}
    for l, idx in by_listener.items():
        idx = np.array(idx)
        ok = ~np.isnan(loo[idx])
        r, o = ratings[idx][ok], loo[idx][ok]
        if len(r) < 20:
            continue
        lean = float((r - o).mean())
        agree = float(np.corrcoef(r, o)[0, 1]) if r.std() > 0 and o.std() > 0 else 0.0
        used = np.bincount(r.astype(int), minlength=6)[1:]
        lid[l] = len(listeners)
        t_stat = agree * math.sqrt((len(r) - 2) / max(1e-9, 1 - agree * agree))
        listeners.append({"n": int(len(r)), "lean": round(lean, 3), "agree": round(agree, 3),
                          "chance": bool(t_stat < 1.645),
                          "mean": round(float(r.mean()), 3), "sd": round(float(r.std(ddof=1)), 3),
                          "hist": [int(x) for x in used]})

    # ---------- does subtracting a listener's leniency make one rating less noisy?  (held out)
    # learn each listener's leniency on a random half of their ratings, apply it to the other half
    half = rng.random(n_ratings) < 0.5
    lean_a = {}
    for l, idx in by_listener.items():
        idx = np.array(idx)
        m = half[idx] & ~np.isnan(loo[idx])
        lean_a[l] = float((ratings[idx][m] - loo[idx][m]).mean()) if m.sum() >= 10 else 0.0
    corrected = ratings.copy()
    for i, (_s, _u, _r, l) in enumerate(rows):
        corrected[i] = ratings[i] - lean_a.get(l, 0.0)
    within_raw, within_cor, dof = 0.0, 0.0, 0
    for s, idx in by_sys.items():
        idx = np.array(idx)
        idx = idx[~half[idx]]                      # held-out half only
        if len(idx) < 3:
            continue
        within_raw += ((ratings[idx] - ratings[idx].mean()) ** 2).sum()
        within_cor += ((corrected[idx] - corrected[idx].mean()) ** 2).sum()
        dof += len(idx) - 1
    sd_raw, sd_cor = math.sqrt(within_raw / dof), math.sqrt(within_cor / dof)
    lean_gain = 1.0 - (sd_cor / sd_raw) ** 2        # share of ratings you get back

    # ---------- voices
    sys_ids = sorted(by_sys, key=lambda s: ratings[by_sys[s]].mean())
    S = len(sys_ids)
    means = np.array([ratings[by_sys[s]].mean() for s in sys_ids])
    sds = np.array([ratings[by_sys[s]].std(ddof=1) for s in sys_ids])
    counts = np.array([len(by_sys[s]) for s in sys_ids])
    hists = np.array([np.bincount(ratings[by_sys[s]].astype(int), minlength=6)[1:] for s in sys_ids])
    # the real ratings of each voice, in one fixed random order, for the replay
    replay = []
    for s in sys_ids:
        r = ratings[by_sys[s]].astype(int)
        rng.shuffle(r)
        replay.append("".join(str(x) for x in r))

    # ---------- reference replays, computed here so test_core.mjs can check the page's rule against this one
    def replay_ref(a, b):
        ra = np.array([int(c) for c in replay[a]], dtype=float)
        rb = np.array([int(c) for c in replay[b]], dtype=float)
        if a == b:
            ra, rb = ra[0:len(ra) - len(ra) % 2:2], ra[1::2]
        n = min(len(ra), len(rb))
        k = np.arange(1, n + 1)
        ma, mb = np.cumsum(ra[:n]) / k, np.cumsum(rb[:n]) / k
        va = np.cumsum(ra[:n] ** 2) / k - ma ** 2
        vb = np.cumsum(rb[:n] ** 2) / k - mb ** 2
        sig = np.sqrt(np.maximum(va + vb, 0.25))
        d = ma - mb
        hit = (np.abs(d) >= sig * boundary(k) / k) & (k >= MIN_LOOK)
        nv = (np.abs(d) >= 1.959964 * sig / np.sqrt(k)) & (k >= MIN_LOOK)
        return {"a": a, "b": b, "n": int(n), "stop": int(k[hit][0]) if hit.any() else 0,
                "first_naive": int(k[nv][0]) if nv.any() else 0, "last_diff": round(float(d[-1]), 6)}
    S_ = len(sys_ids)
    ref_pairs = [(129, 102), (149, 59), (186, 185), (87, 87), (0, S_ - 1), (40, 41), (93, 93), (10, 120), (170, 180), (60, 61)]
    reference = [replay_ref(a, b) for a, b in ref_pairs]

    # ---------- every pair: how many ratings per voice for an 80% chance of a significant difference
    iu, ju = np.triu_indices(S, 1)
    gap = np.abs(means[iu] - means[ju])
    var_sum = sds[iu] ** 2 + sds[ju] ** 2
    z = 1.959964 + 0.841621
    with np.errstate(divide="ignore"):
        n80 = z * z * var_sum / (gap ** 2)
    n80 = np.maximum(n80, 2.0)
    budget = int(np.median(counts))
    unres = np.zeros(S, dtype=int)                      # voices each voice cannot be told from with the full budget
    np.add.at(unres, iu, n80 > budget)
    np.add.at(unres, ju, n80 > budget)
    # is the design balanced: every listener hears every voice exactly once?
    seen = defaultdict(int)
    for (sy, _u, _r, l) in rows:
        seen[(sy, l)] += 1
    once_each = all(v == 1 for v in seen.values()) and len(seen) == S * len(by_listener)

    # ---------- the same pairs, using each listener's own two scores (the design is balanced, so this is possible)
    # paired need = z^2 * var(score_a - score_b within a listener) / gap^2, in listeners
    lkeys = sorted(by_listener)
    lpos = {l: k for k, l in enumerate(lkeys)}
    spos = {sy: k for k, sy in enumerate(sys_ids)}
    grid = np.full((len(lkeys), S), np.nan)
    for (sy, _u, r, l) in rows:
        grid[lpos[l], spos[sy]] = r
    paired_ratio = None
    n80_paired = None
    if once_each and not np.isnan(grid).any():
        centered = grid - grid.mean(axis=0)
        cov = centered.T @ centered / (grid.shape[0] - 1)
        var_d = np.maximum(cov[iu, iu] + cov[ju, ju] - 2 * cov[iu, ju], 1e-9)
        with np.errstate(divide="ignore"):
            n80_paired = np.maximum(z * z * var_d / (gap ** 2), 2.0)
        paired_ratio = var_d / (cov[iu, iu] + cov[ju, ju])

    # ---------- simulated tests: fixed budget against stop-when-sure, same resampled ratings
    # each voice gets REPS streams of CAP ratings drawn from its own real ratings
    cum = np.empty((S, REPS, CAP), dtype=np.float32)
    cum2 = np.empty((S, REPS, CAP), dtype=np.float32)
    for k, s in enumerate(sys_ids):
        pool = ratings[by_sys[s]]
        draw = rng.choice(pool, size=(REPS, CAP), replace=True).astype(np.float32)
        cum[k] = np.cumsum(draw, axis=1)
        cum2[k] = np.cumsum(draw * draw, axis=1)
    nn = np.arange(1, CAP + 1, dtype=np.float32)
    bound = boundary(nn).astype(np.float32)
    look = nn >= MIN_LOOK
    grid_i = np.array(GRID) - 1

    def run(a_cum, a_cum2, b_cum, b_cum2):
        """One block of tests. Returns stop time (CAP+1 if never), sign at stop, and fixed-design calls on GRID."""
        d = a_cum - b_cum                                            # running sum of differences
        va = a_cum2 / nn - (a_cum / nn) ** 2
        vb = b_cum2 / nn - (b_cum / nn) ** 2
        sig = np.sqrt(np.maximum(va + vb, 0.25))                     # floor: two raters agreeing early is not certainty
        hit = (np.abs(d) >= sig * bound) & look
        first = np.where(hit.any(axis=-1), hit.argmax(axis=-1), CAP)  # index of first crossing
        sign_at = np.sign(np.take_along_axis(d, np.minimum(first, CAP - 1)[..., None], axis=-1)[..., 0])
        dg, sg = d[..., grid_i], sig[..., grid_i]
        ng = nn[grid_i]
        fixed_sig = np.abs(dg) / ng >= 1.959964 * sg / np.sqrt(ng)
        return first + 1, sign_at, fixed_sig, np.sign(dg)

    P = len(iu)
    truth = np.sign(means[iu] - means[ju])
    stop_all = np.empty((P, REPS), dtype=np.int16)
    seq_ok = np.zeros((P, len(GRID)), dtype=np.float32)   # share of tests rightly decided by cap c
    seq_bad = np.zeros((P, len(GRID)), dtype=np.float32)
    seq_cost = np.zeros((P, len(GRID)), dtype=np.float32)  # mean ratings per voice spent with cap c
    fix_ok = np.zeros((P, len(GRID)), dtype=np.float32)
    fix_bad = np.zeros((P, len(GRID)), dtype=np.float32)
    CH = 400
    for a in range(0, P, CH):
        b = min(P, a + CH)
        ii, jj = iu[a:b], ju[a:b]
        stop, sgn, fsig, fsgn = run(cum[ii], cum2[ii], cum[jj], cum2[jj])
        t = truth[a:b, None]
        stop_all[a:b] = stop
        for g, c in enumerate(GRID):
            done = stop <= c
            seq_ok[a:b, g] = (done & (sgn == t)).mean(axis=1)
            seq_bad[a:b, g] = (done & (sgn != t)).mean(axis=1)
            seq_cost[a:b, g] = np.minimum(stop, c).mean(axis=1)
            fix_ok[a:b, g] = (fsig[..., g] & (fsgn[..., g] == t)).mean(axis=1)
            fix_bad[a:b, g] = (fsig[..., g] & (fsgn[..., g] != t)).mean(axis=1)

    # a voice against itself: how often does each design cry wolf?
    perm = np.roll(np.arange(REPS), 1)
    stop0, _s0, fsig0, _f0 = run(cum, cum2, cum[:, perm], cum2[:, perm])
    null_seq = float((stop0 <= CAP).mean())
    null_fix = float(fsig0[..., -1].mean())
    # and what peeking does to the ordinary test: declare a winner the first time p < 0.05
    d0 = cum - cum[:, perm]
    va0 = cum2 / nn - (cum / nn) ** 2
    vb0 = cum2[:, perm] / nn - (cum[:, perm] / nn) ** 2
    sig0 = np.sqrt(np.maximum(va0 + vb0, 0.25))
    peek = ((np.abs(d0) / nn >= 1.959964 * sig0 / np.sqrt(nn)) & look).any(axis=-1)
    null_peek = float(peek.mean())

    bands = {"all": np.ones(P, bool), "under_1": gap < 1.0, "under_05": gap < 0.5, "under_025": gap < 0.25}
    curves = {}
    for name, m in bands.items():
        curves[name] = {
            "pairs": int(m.sum()),
            "fixed": [{"n": c, "ok": round(float(fix_ok[m, g].mean()), 4), "bad": round(float(fix_bad[m, g].mean()), 4)}
                      for g, c in enumerate(GRID)],
            "adaptive": [{"cap": c, "cost": round(float(seq_cost[m, g].mean()), 2),
                          "ok": round(float(seq_ok[m, g].mean()), 4), "bad": round(float(seq_bad[m, g].mean()), 4)}
                         for g, c in enumerate(GRID)],
        }

    # where the stop-when-sure tests ended (all pairs, all simulated tests)
    edges = [6, 8, 12, 16, 24, 32, 48, 64, 96, 128, 192, 256, 400]
    flat = stop_all.ravel()
    stops = []
    lo = MIN_LOOK
    for e in edges:
        hi = e
        stops.append({"from": lo, "to": hi, "share": round(float(((flat >= lo) & (flat <= hi)).mean()), 4)})
        lo = hi + 1
    never = float((flat > CAP).mean())
    med_stop = np.median(np.where(stop_all > CAP, CAP, stop_all), axis=1)

    def fixed_n_for(target, m):
        """Smallest fixed budget on GRID whose share of right calls reaches target, and what stop-when-sure
        spends to reach the same share."""
        f = [fix_ok[m, g].mean() for g in range(len(GRID))]
        s_ok = [seq_ok[m, g].mean() for g in range(len(GRID))]
        s_cost = [seq_cost[m, g].mean() for g in range(len(GRID))]
        fn = next((GRID[g] for g in range(len(GRID)) if f[g] >= target), None)
        sc = next((s_cost[g] for g in range(len(GRID)) if s_ok[g] >= target), None)
        return fn, (round(float(sc), 1) if sc is not None else None)

    def fair(m):
        """Stop-when-sure at the largest cap against a fixed budget: same answers, and same spend."""
        fx = np.log(np.array(GRID, dtype=float))
        fy = np.array([fix_ok[m, g].mean() for g in range(len(GRID))])
        a_ok, a_cost = float(seq_ok[m, -1].mean()), float(seq_cost[m, -1].mean())
        same_answers_n = float(np.exp(np.interp(a_ok, fy, fx))) if a_ok <= fy[-1] else None
        same_spend_ok = float(np.interp(math.log(a_cost), fx, fy))
        return {"adaptive_ok": round(a_ok, 4), "adaptive_cost": round(a_cost, 1),
                "fixed_n_for_same_ok": None if same_answers_n is None else round(same_answers_n, 0),
                "fixed_ok_at_same_cost": round(same_spend_ok, 4)}

    summary = {
        "fair": {name: fair(m) for name, m in bands.items()},
        "once_each": bool(once_each),
        "unres_median": float(np.median(unres)), "unres_max": int(unres.max()),
        "unres_mid_median": float(np.median(unres[60:100])), "unres_top20_median": float(np.median(unres[S - 20:])),
        "sd_mid": round(float(sds[60:100].mean()), 2), "sd_top20": round(float(sds[S - 20:].mean()), 2),
        "share_n80_le_8": round(float((n80 <= 8).mean()), 4), "share_n80_le_24": round(float((n80 <= 24).mean()), 4),
        "lean_over_half": int(sum(abs(l["lean"]) > 0.5 for l in listeners)),
        "listeners_like_chance": int(sum(l["chance"] for l in listeners)),
        "listeners_low_agreement": int(sum((not l["chance"]) and l["agree"] < 0.4 for l in listeners)),
        "paired_ratio_median": None if paired_ratio is None else round(float(np.median(paired_ratio)), 4),
        "n80_paired_median": None if n80_paired is None else round(float(np.median(n80_paired)), 1),
        "paired_over_budget_share": None if n80_paired is None else round(float((n80_paired > budget).mean()), 4),
        "ratings": n_ratings, "voices": S, "listeners": len(listeners), "clips": len(by_utt),
        "ratings_per_voice_min": int(counts.min()), "ratings_per_voice_median": int(np.median(counts)),
        "ratings_per_listener_median": int(np.median([l["n"] for l in listeners])),
        "mos_min": round(float(means.min()), 2), "mos_max": round(float(means.max()), 2),
        "sd_one_rating": round(sd_raw, 3), "sd_one_rating_lean_corrected": round(sd_cor, 3),
        "lean_gain_share": round(lean_gain, 4),
        "lean_p05": round(float(np.percentile([l["lean"] for l in listeners], 5)), 2),
        "lean_p95": round(float(np.percentile([l["lean"] for l in listeners], 95)), 2),
        "lean_min": min(l["lean"] for l in listeners), "lean_max": max(l["lean"] for l in listeners),
        "agree_median": round(float(np.median([l["agree"] for l in listeners])), 2),
        "agree_min": min(l["agree"] for l in listeners),
        "listeners_agree_under_04": int(sum(l["agree"] < 0.4 for l in listeners)),
        "pairs": int(P),
        "n80_median": round(float(np.median(n80)), 1),
        "pairs_n80_over_budget_share": round(float((n80 > np.median(counts)).mean()), 4),
        "top20_n80_median": None,
        "null_false_alarm_adaptive": round(null_seq, 4), "null_false_alarm_fixed": round(null_fix, 4),
        "null_false_alarm_peeking": round(null_peek, 4),
        "never_stopped_share": round(never, 4),
        "median_stop_all_pairs": float(np.median(med_stop)),
        "match": {name: dict(zip(("fixed_n", "adaptive_cost"), fixed_n_for(t, m)), target=t)
                  for name, (t, m) in {"all_90": (0.90, bands["all"]), "all_95": (0.95, bands["all"]),
                                       "under_1_80": (0.80, bands["under_1"]),
                                       "under_05_50": (0.50, bands["under_05"])}.items()},
        "params": {"alpha": ALPHA, "rho": RHO, "min_look": MIN_LOOK, "cap": CAP, "reps": REPS, "seed": SEED},
    }
    top = S - 20
    mt = (iu >= top) & (ju >= top)
    summary["top20_n80_median"] = round(float(np.median(n80[mt])), 0)
    summary["top20_pairs_over_budget_share"] = round(float((n80[mt] > np.median(counts)).mean()), 4)

    data = {
        "voices": [{"mean": round(float(means[k]), 3), "sd": round(float(sds[k]), 3), "n": int(counts[k]),
                    "hist": [int(x) for x in hists[k]], "unres": int(unres[k])} for k in range(S)],
        "replay": replay,
        "listeners": listeners,
        "curves": curves,
        "stops": stops, "never": round(never, 4),
        "summary": summary,
        "rule": {"alpha": ALPHA, "rho": RHO, "min_look": MIN_LOOK, "var_floor": 0.25},
        "reference": reference,
    }
    (out / "data.json").write_text(json.dumps(data, separators=(",", ":")))
    (out / "summary.json").write_text(json.dumps(summary, indent=1))
    print(json.dumps(summary, indent=1))
    print("data.json bytes:", (out / "data.json").stat().st_size)


if __name__ == "__main__":
    main()
