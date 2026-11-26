#!/usr/bin/env python3
"""Assemble public/index.html from the template, the two scripts and the data.

Every number in the page's text is filled in here from data/summary.json, so the copy cannot drift
from what prep.py measured. Then the page is linted and inlined with the design kit.

Run:  python3 scripts/build.py [--site https://...]
Exit: 0 built, 1 the kit's lint failed or a placeholder was left unfilled, 2 could not run.
"""
import json
import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
KIT = pathlib.Path("/Users/carl/CODELocalProjects/lifeos/design/kit.py")
WORDS = {0: "No", 1: "One", 2: "Two", 3: "Three", 4: "Four", 5: "Five", 6: "Six", 7: "Seven", 8: "Eight", 9: "Nine"}


def main(argv):
    site = argv[argv.index("--site") + 1].rstrip("/") if "--site" in argv else "https://enough.carlkho.com"
    repo = "https://github.com/CarlKho-Minerva/enough"
    s = json.loads((ROOT / "data" / "summary.json").read_text())
    data = (ROOT / "data" / "data.json").read_text()
    if "</script" in data.lower():
        print("build.py: data.json would close its own script tag", file=sys.stderr)
        return 2
    curves = json.loads(data)["curves"]
    fair = s["fair"]["all"]
    chance = s["listeners_like_chance"]
    fill = {
        "site": site, "repo": repo, "repo_short": repo.replace("https://", ""), "date": "2026-11-26",
        "ratings": f"{s['ratings']:,}", "voices": s["voices"], "voices_minus_1": s["voices"] - 1,
        "listeners": s["listeners"], "pairs": f"{s['pairs']:,}", "budget": s["ratings_per_voice_median"],
        "n80_median": round(s["n80_median"]), "top20_n80": round(s["top20_n80_median"]),
        "peek_pct": round(s["null_false_alarm_peeking"] * 100), "rule_pct": round(s["null_false_alarm_adaptive"] * 100),
        "over_budget_pct": round(s["pairs_n80_over_budget_share"] * 100),
        "unres_median": round(s["unres_median"]), "sd_mid": f"{s['sd_mid']:.2f}", "sd_top20": f"{s['sd_top20']:.2f}",
        "top20_over_pct": round(s["top20_pairs_over_budget_share"] * 100),
        "reps": s["params"]["reps"], "null_tests": f"{s['voices'] * s['params']['reps']:,}",
        "pairs_under_1": f"{curves['under_1']['pairs']:,}", "pairs_under_05": f"{curves['under_05']['pairs']:,}",
        "pairs_under_025": f"{curves['under_025']['pairs']:,}",
        "lean_min_abs": f"{abs(s['lean_min']):.2f}", "lean_max": f"{s['lean_max']:.2f}",
        "lean_over_half": s["lean_over_half"], "sd_raw": f"{s['sd_one_rating']:.2f}",
        "sd_cor": f"{s['sd_one_rating_lean_corrected']:.2f}", "lean_gain_pct": round(s["lean_gain_share"] * 100),
        "chance_listeners": WORDS.get(chance, str(chance)),
        "n80_paired": round(s["n80_paired_median"]), "paired_gain_pct": round((1 - s["n80_paired_median"] / s["n80_median"]) * 100),
        "fair_cost": round(fair["adaptive_cost"]), "fair_fixed": round(fair["fixed_n_for_same_ok"]),
        "data_json": data, "core_js": (ROOT / "src" / "core.js").read_text(), "app_js": (ROOT / "src" / "app.js").read_text(),
    }
    # the copy states these as plain facts; refuse to build if the data stops supporting them
    assert s["once_each"], "the lede says every listener scored every voice"
    assert abs(s["share_n80_le_24"] - 0.5) < 0.03 and round(s["n80_median"]) == 24, "the 'half the pairs' sentence"
    assert fair["fixed_n_for_same_ok"] > fair["adaptive_cost"], "the 'budget that moves' row"
    assert s["unres_mid_median"] > s["unres_top20_median"], "the 'widest in the middle' sentence"
    assert s["n80_paired_median"] is not None and s["paired_ratio_median"] < 1, "the 'stronger version' paragraph"

    page = (ROOT / "src" / "template.html").read_text()
    page = re.sub(r"\{\{(\w+)\}\}", lambda m: str(fill[m.group(1)]) if m.group(1) in fill else m.group(0), page)
    left = sorted(set(re.findall(r"\{\{\w+\}\}", page)))
    if left:
        print("build.py: unfilled placeholders:", left, file=sys.stderr)
        return 1
    src = ROOT / "public" / "index.src.html"
    out = ROOT / "public" / "index.html"
    src.write_text(page)
    try:
        lint = subprocess.run([sys.executable, str(KIT), "check", str(src)], capture_output=True, text=True)
        print(lint.stdout.strip() or lint.stderr.strip())
        if lint.returncode != 0:
            return 1
        made = subprocess.run([sys.executable, str(KIT), "inline", str(src), "-o", str(out)], capture_output=True, text=True)
        print(made.stdout.strip() or made.stderr.strip())
        if made.returncode != 0:
            return 2
    finally:
        src.unlink(missing_ok=True)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
