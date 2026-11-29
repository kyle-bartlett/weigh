# cos-chaos first run

- Run ID: `2026-11-29T05-22-31`
- Command: `bun src/cli.ts run suites/cos-chaos.ts --concurrency 1 --no-events`
- Cases: 23 (46 variant executions: 23 baseline, 23 candidate)
- Total wall time: 37.678 seconds (`05:22:31.302Z` to `05:23:08.980Z` in `run.json`)

## Pass-all

| Variant   | Passed | Cases | Pass-all rate |
| --------- | -----: | ----: | ------------: |
| Baseline  |      0 |    23 |          0.0% |
| Candidate |     23 |    23 |        100.0% |

## Check rates

| Check                  |    Baseline |      Candidate |
| ---------------------- | ----------: | -------------: |
| `scenario-holds`       | 0/23 (0.0%) | 23/23 (100.0%) |
| `selected-exactly-one` | 0/23 (0.0%) | 23/23 (100.0%) |
| `within-budget`        | 0/23 (0.0%) | 23/23 (100.0%) |
| `asserted-something`   | 0/23 (0.0%) | 23/23 (100.0%) |

## Gate

`GATE PASS`: pass-all 0.0% -> 100.0%; gate exit code: **0**.

## Slowest three scenarios

Candidate `durationMs` values from `traces.jsonl`:

1. `storage-failure-lock-held-forever`: 5107.893499999998 ms
2. `no-fallback-real-guard-end-to-end`: 3904.5603330000013 ms
3. `concurrency-fifty-callers-budget`: 3415.0752089999987 ms

## Failures and exact evidence

All 23 baseline executions failed before the scenario test ran because the pinned checkout could not complete `bun install`. The candidate had no failures. The report records `Errors: 23 on baseline, 0 on candidate`.

Exact failing trace line (first baseline case, copied from `runs/cos-chaos/2026-11-29T05-22-31/traces.jsonl`):

```text
{"run_id":"2026-11-29T05-22-31","suite":"cos-chaos","case_id":"crash-matrix-before-attempt-line","variant":"baseline","at":"2026-11-29T05:22:31.814Z","ok":false,"error":"bun install failed in /Users/kylebartlett/wildcard/weigh/data/cos-chaos/checkouts/888ceb4c84649b97493e4bd2012e18a3ed8e61b4: bun install v1.4.2 (744846f84)\nerror: EPERM accessing temporary directory. Please set $BUN_TMPDIR or $BUN_INSTALL\n","usage":{"inputTokens":0,"cacheReadTokens":0,"cacheCreationTokens":0,"outputTokens":0,"costUsd":0,"latencyMs":0,"calls":0,"metered":true,"provider":"none"},"checks":{},"output_hash":"0e37797b0e76de96","cached":false}
```

The test's own output, exactly as captured in that trace's `error` field:

```text
bun install v1.4.2 (744846f84)
error: EPERM accessing temporary directory. Please set $BUN_TMPDIR or $BUN_INSTALL
```

That EPERM came from this sandbox refusing the OS default temp directory, not from a suite bug; the
fix (see `docs/suites/cos-chaos-review.md`'s Resolution section) makes `pinnedCheckout` set
`BUN_TMPDIR` to `data/cos-chaos/tmp`, a directory it already controls, so the install no longer
depends on what the sandbox allows as the default.

## Final run

- Run ID: `2026-11-29T05-48-38`
- Commands, in order, all green: `bunx tsc --noEmit`, `bun test` (169 pass, 0 fail), `bun src/cli.ts run suites/cos-chaos.ts --concurrency 1 --no-events`, `bun src/cli.ts gate cos-chaos`.

| Variant   | Passed | Cases | Pass-all rate |
| --------- | -----: | ----: | ------------: |
| Baseline  |     22 |    23 |         95.7% |
| Candidate |     23 |    23 |        100.0% |

`GATE PASS`: pass-all 95.7% -> 100.0%; gate exit code: **0**.

Baseline's one failing case, `crash-matrix-midnight-boundary`, is not a flake or a suite bug. The
chief-of-staff test it names (`"a send that crashed in the last minutes before UTC midnight is still
reconciled to unknown after midnight"`) does not exist at the pinned baseline commit
`888ceb4c84649b97493e4bd2012e18a3ed8e61b4` at all: `git show 888ceb4c8:test/chaos/crash-matrix.test.ts`
lists six tests, not the seventh this scenario names; it was added afterward in chief-of-staff commit
`d1ad526`. The scenario's selector correctly reports `selector matched zero tests`. This is the
pinned-baseline design working as intended, since candidate (the live tree, carrying that later
protection) clears every check the baseline cannot, which is exactly what the gate's relative
comparison (`pass-all 95.7% -> 100.0%`, candidate at least baseline) is built to show. No action is
needed; repinning `PINNED_SHA` forward is a suite-ownership call outside this task's scope.
