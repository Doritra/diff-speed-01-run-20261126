[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/Doritra/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/Doritra/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

# Diff two texts faster

A faster drop-in for makefun-diff 1.0.0: `solve.js` answers every case
exactly as makefun-diff does, in less CPU time. `main.ts` is the program
the harness runs: it reads every case from `/input/cases.json`, answers
each one alone with `run()`, and writes `/output/answers.json`.

## How it is faster

- Lines are cut with `indexOf` (no split-and-rejoin) and interned to small
  integers, so the search compares ints, never strings.
- Myers's greedy search runs on one flat `Int32Array` holding every depth's
  V row, with the reference's exact rule (furthest into the old text,
  deletion on a tie, no edge-diagonal pruning). The script is recovered by
  backtracking through the stored rows instead of by linked path objects,
  so the search allocates nothing per step.
- The patch is built from separate pieces joined once, never one
  concatenated string per line.

On the kit's practice set the four cases answer byte-identically to the
reference and the program runs about twice as fast as the house baseline
on this machine.

## Run

    mkdir -p out && MAKEFUN_INPUT_DIR=<cases> MAKEFUN_OUTPUT_DIR=out node main.ts

Node 22 or later, no dependencies, no network. Repeated runs write
identical bytes.
