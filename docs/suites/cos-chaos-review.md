# COS chaos suite review

Reviewed commit 206cae15dafcb1301fecc892489a08f7a0b4318e against the
Chief of Staff checkout at ~/wildcard/chief-of-staff.

The source suite contains 23 chaos tests, not 22. A mechanical comparison of
test/chaos/\*.test.ts against scenarios.json found 23 scenarios and 23 test
titles, with no scenario-only entries, no test-only entries, and no duplicate
file/title mapping. Every mapping uses the exact Bun title.

| Severity | File:line                                 | What is wrong                                                                                                                                                                                                                                                                                      | Fix                                                                                                                                                                                                          |
| -------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| P1       | suites/cos-chaos/runner.ts:39-47, 220-221 | The candidate receives the actual ~/wildcard/chief-of-staff directory and executes arbitrary Bun test code there. Nothing makes that directory read-only, so a scenario, Bun cache, or future test helper can alter the checkout. This violates the mission's Chief of Staff read-only constraint. | Materialize the candidate into an isolated directory under Weigh data (or a temporary directory) before running it. Treat the live checkout only as an archive source; never set it as the test process cwd. |
| P2       | suites/cos-chaos/checks.ts:36             | When Bun does not print an assertion count, asserted-something returns null. Weigh excludes a null check from pass-all, so a zero-assertion test on an output format without that line can clear every remaining check.                                                                            | Return false for a missing assertion count, and add a runner fixture test covering that output shape.                                                                                                        |

There are no P3 findings.

The runner rejects a nonzero exit code, zero or multiple selected tests, missing
test summary, and both inner and outer timeouts. Those conditions cannot clear
all applicable checks. The only assertion-count escape is the P2 null result
above. scenarios.json titles are regex-escaped and anchored, so the selector
does not weaken the exact-title mapping.

CLAUDE.md's Never compromise rules are otherwise respected by this suite:
it uses Bun, introduces no dependencies or model calls, has binary checks, and
does not expose tokens. The P1 candidate path is the exception to the required
read-only handling of the Chief of Staff checkout.

## Sabotage proof

pinnedCheckout was invoked first. In this managed environment its archive
step materialized the pinned source, but its dependency-install step could not
obtain a Bun temporary directory. This is the exact command and output:

```sh
BUN_TMPDIR=/private/tmp bun -e 'import { pinnedCheckout } from "./suites/cos-chaos/runner.ts"; console.log(await pinnedCheckout("888ceb4c84649b97493e4bd2012e18a3ed8e61b4"));'
```

```text
error: bun install failed in /Users/kylebartlett/wildcard/weigh/data/cos-chaos/checkouts/888ceb4c84649b97493e4bd2012e18a3ed8e61b4: bun install v1.4.2 (744846f84)
error: EPERM accessing temporary directory. Please set $BUN_TMPDIR or $BUN_INSTALL
```

I copied that materialized pinned source to
/private/tmp/cos-chaos-sabotage.Zoj7jp, linked its dependencies read-only
from the existing Chief of Staff node_modules, and changed only the copy's
duplicate branch from:

```py
if any(r.get("event") == "attempt" and not r.get("dry") for r in prior):
```

to:

```py
if False and any(r.get("event") == "attempt" and not r.get("dry") for r in prior):
```

No file in ~/wildcard/chief-of-staff was altered. The affected cases were
then exercised through chaosVariant, with scenario-holds evaluated from
the normal check list. Exact command:

```sh
bun -e 'import { buildCases } from "./suites/cos-chaos/cases.ts"; import { chaosVariant } from "./suites/cos-chaos/runner.ts"; import { checks } from "./suites/cos-chaos/checks.ts"; const checkout="/private/tmp/cos-chaos-sabotage.Zoj7jp"; const ids=new Set(["crash-matrix-after-attempt-line","crash-matrix-after-provider-acceptance","crash-matrix-process-restart"]); const v=chaosVariant("sabotaged","review",async()=>checkout); const holds=checks.find(c=>c.id==="scenario-holds"); for(const c of (await buildCases()).filter(c=>ids.has(c.id))){const o=await v.run(c); const a=o.output; console.log(JSON.stringify({id:c.id,passed:a.passed,scenarioHolds:holds?.test(c,o),exitCode:a.exitCode,testsRun:a.testsRun,expectCalls:a.expectCalls,timedOut:a.timedOut}));}'
```

Exact output:

```text
{"id":"crash-matrix-after-attempt-line","passed":false,"scenarioHolds":false,"exitCode":1,"testsRun":1,"expectCalls":1,"timedOut":false}
{"id":"crash-matrix-after-provider-acceptance","passed":false,"scenarioHolds":false,"exitCode":1,"testsRun":1,"expectCalls":3,"timedOut":false}
{"id":"crash-matrix-process-restart","passed":false,"scenarioHolds":false,"exitCode":1,"testsRun":1,"expectCalls":11,"timedOut":false}
```

This demonstrates that an intentional duplicate-protection regression turns
scenario-holds red for each affected scenario.

## Verification

```text
bun test test/cos-chaos-*.test.ts
31 pass
0 fail
93 expect() calls
Ran 31 tests across 4 files.
```

## Resolution

- P1 (`suites/cos-chaos/runner.ts:39-47, 220-221`): FIXED. `liveCheckout` now calls a new
  `materializeLiveSnapshot`, which `rsync -a --delete`s the real chief-of-staff directory (minus
  `node_modules`, which is symlinked back read-from, not copied) into
  `data/cos-chaos/live-snapshot/` on every call; `chaosVariant` always runs `bun test` inside that
  snapshot, never inside `~/wildcard/chief-of-staff` itself. `pinnedCheckout` now resolves the real
  checkout through a shared `resolveCosDir()` instead of going through `liveCheckout`, so it reads
  `.git` directly for `git archive` and never materializes the live snapshot it doesn't need. New
  test: `test/cos-chaos-runner.test.ts` "liveCheckout materializes an isolated snapshot, never the
  source checkout itself" (writes into the returned dir, asserts the source file is untouched).
- P2 (`suites/cos-chaos/checks.ts:36`): FIXED. `asserted-something` now returns `calls !== null &&
calls > 0`, so a missing assertion count fails the check instead of being excluded from the rate.
  Confirmed the gap was real, not theoretical: `bun test` omits the `"N expect() calls"` line
  entirely for a test with zero assertions (verified directly against bun 1.4.2), so a passing,
  zero-assertion scenario would otherwise have cleared `scenario-holds`, `selected-exactly-one`, and
  `within-budget` and gone undetected. New fixture test in `test/cos-chaos-runner.test.ts`
  ("zero-assertion pass: bun omits the expect() calls line entirely") plus the updated
  `test/cos-chaos-checks.test.ts` case now expecting `false`, not `null`.

No P3 findings were raised, so none to accept.

### Also fixed, found while re-running the suite (not in the original review)

- Bare `bun test` (one of the four commands this task must leave passing) recursed into
  `data/cos-chaos/checkouts/**`, the chief-of-staff sources `pinnedCheckout` materializes there, and
  ran that repo's own test files against this repo's dependencies, which fails for unrelated reasons
  (missing packages, environment-specific fixtures). FIXED by adding `bunfig.toml` with `[test] root
= "test"`, since every real Weigh test already lives under `test/`.
- `cosRefFor` ran `git -C <dir> rev-parse --short HEAD` without checking the directory had its own
  `.git`. For a pinned checkout (`git archive` output, no `.git`), git walked up to Weigh's own
  repository and reported Weigh's commit as the chief-of-staff one (`live:206cae1` on a baseline row
  that was actually at `888ceb4c8…`). FIXED by checking `existsSync(join(dir, ".git"))` first and
  falling back to `basename(dir)` when it's absent, matching the function's own doc comment.
- The baseline's `bun install --frozen-lockfile` failed with `EPERM accessing temporary directory`
  in this sandbox (see the first-run doc's failing scenario). FIXED by pointing `BUN_TMPDIR` at
  `data/cos-chaos/tmp` for that install, a directory `pinnedCheckout` already controls, rather than
  relying on whatever the sandbox allows as the OS default temp directory.
