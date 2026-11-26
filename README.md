# enough.

When to stop a listening test: https://enough.carlkho.com

A public listening test had 304 people each score 187 voices from 1 to 5. That is 56,848 ratings. This page
replays them one listener at a time to measure how many ratings a comparison needs before the result can be
believed, and what an evaluation platform could do to need fewer.

## What the data says

| Finding | Number |
|---|---|
| Ratings per voice an ordinary test needs for a typical pair (80% power, two-sided 5%) | 24 |
| The same for a pair drawn from the 20 best voices | 371 |
| Pairs that need more than the 304 ratings per voice the test collected | 15% |
| Voices a typical voice cannot be told from, even with every rating | 30 of 186 |
| False winners when a result is checked after every rating and stopped at the first p under 0.05 | 48% |
| False winners under the stopping rule used here (it promises at most 5%) | 4% |
| Ratings per voice to settle 87% of all pairs: stop when sure, against a fixed budget | 91 against 215 |
| The same comparison on pairs closer than 0.25 points | 333 against 197 (stopping early costs more) |
| Spread of one rating before and after subtracting each listener's leniency (held out) | 0.93 to 0.86, worth 15% of the budget |
| Listeners a typical pair needs when each one's two scores are compared directly (paired) | 19 against 24 |
| Listeners whose agreement with the others is no better than chance (one-sided 5% test) | 3 of 304 |

## How it is computed

`scripts/prep.py` reads the raw rating files and writes `data/data.json` and `data/summary.json`. Every number in
the page's text is filled in from `summary.json` by `scripts/build.py`, which refuses to build if the data stops
supporting a sentence.

- **Listeners.** Each rating is compared with the mean of the other seven people who scored the same clip. A
  listener's leniency is the mean of those differences; their agreement is the correlation. The leniency
  correction is learned on a random half of each listener's ratings and measured on the other half.
- **Pairs.** For each of the 17,391 pairs, the ratings per voice an ordinary test needs for an 80% chance of a
  significant difference: `(1.96 + 0.84)^2 * (sd_a^2 + sd_b^2) / gap^2`.
- **The stopping rule.** After `n` ratings per voice, with running difference `d` and plug-in spread
  `s = sqrt(var_a + var_b)`, stop when `|d| >= s * sqrt((n + rho) * ln((n + rho) / (rho * alpha^2))) / n`.
  This is Robbins' normal-mixture boundary (Howard, Ramdas, McAuliffe and Sekhon 2021, eq. 14) with
  `alpha = 0.05` and `rho = 12`, no look before 6 ratings, and a floor of 0.25 on the variance so two raters
  agreeing early is not read as certainty. It is one standard choice, not a tuned one.
- **Paired version.** Every listener scored every voice once, so for each pair the variance of one listener's
  difference replaces `sd_a^2 + sd_b^2` in the formula above.
- **Fixed budget against stop when sure.** A pair counts as settled, or called correctly, when the test is
  significant and points the right way; the truth is the sign of the gap between the two pools. Budgets for
  stop when sure are means over runs, with at most 400 ratings per voice allowed. Every pair is run 120 times. Each voice's stream is drawn with
  replacement from its own real ratings, so the truth for a pair is the gap between the two pools. The fixed
  design tests once at `n`; the other design stops at the boundary or at the cap. A voice against a second,
  independent stream of itself gives the false-alarm rates (22,440 tests).
- **The replay on the page** uses each voice's 304 real ratings in one stored random order (reshuffle draws a
  new order). A voice against itself splits its ratings into two halves of 152.

`src/core.js` holds the same rule for the browser. `test_core.mjs` checks it against ten reference replays that
`prep.py` computes independently.

## Rebuild

```
# 1. the ratings: main.tar.gz from https://zenodo.org/records/6572573, unpack DATA/sets
uv run --with numpy python -I scripts/prep.py <path to DATA/sets> data
# 2. the page and the link preview
python3 scripts/build.py
node scripts/og.mjs
# 3. tests
node --test test_core.mjs
node test_page.mjs
```

The page is styled with my own design kit (dark, pixel type, data drawn as dots), which is not in this repo;
`scripts/build.py` and `scripts/og.mjs` expect it on my machine. `public/index.html` and `public/og.png` are the
built page and its link preview, with everything inlined.

## Data

BVCC, the main track of the VoiceMOS Challenge 2022: Erica Cooper and Junichi Yamagishi, "How do Voices from
Past Speech Synthesis Challenges Compare Today?" (2021), and Wen-Chin Huang, Erica Cooper, Yu Tsao, Hsin-Min
Wang, Tomoki Toda and Junichi Yamagishi, "The VoiceMOS Challenge 2022" (arXiv:2203.11389). The listening test
results are BSD 3-Clause, copyright 2022 Yamagishi Laboratory, National Institute of Informatics; the notice is
in `LICENSE-DATA.txt`. `data/data.json` holds the scores per voice in shuffled order and per-listener summaries.
Listener identifiers and demographics are not included. No audio is used.

## Limits

- Voices from 2008 to 2020 and a single listening test of English speech. Current voices sit closer together.
- No side by side preference data, so the saving from switching test type near the top is not measured here.
- The replay draws ratings in random order. A real test hands out clips in batches, and listeners tire.
- The replay and the simulations draw a voice's ratings as independent. The paired row above shows what using
  the shared listeners is worth; I did not rerun the stopping rule on paired differences.
