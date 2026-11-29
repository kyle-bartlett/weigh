# cos-chaos

A deterministic, no-model suite. It measures whether chief-of-staff's chaos
tests (failure-injection bun tests: a killed process, a timed-out call, a
malformed reply) still pass, and whether they pass inside the time budget
each scenario names. No LLM call is made by this suite itself; it drives
`bun test` against a checkout and scores the exit code and output.

## Cases

`suites/cos-chaos/scenarios.json` lists every scenario as a `Scenario`:
`id`, `file` and `name` (the exact bun test title) locating the test
inside chief-of-staff, `family` grouping related scenarios, `invariant`
stating what must still hold, and `budgetMs` the time allowed.
`buildCases()` in `suites/cos-chaos/cases.ts` reads that file and turns
each entry into one Weigh `Case`, with the scenario itself as the input
(`ChaosInput`, a type alias for `Scenario`). Nothing is fetched or
generated; the file is the full set of cases.

## Baseline and candidate

Both variants run the same scenarios against a chief-of-staff checkout; the
only difference is which commit that checkout is at. The baseline is
chief-of-staff pinned to commit `888ceb4c84649b97493e4bd2012e18a3ed8e61b4`
(`pinnedCheckout` in `suites/cos-chaos/runner.ts`); it is fixed, so its
pass rate only changes when someone repins it. The candidate is
chief-of-staff's live working tree (`liveCheckout`); it moves with every
commit on that repo, so a regression there shows up as a candidate drop
against the pinned baseline. `chaosVariant(name, description, checkout)`
wires a named variant to whichever checkout function it is given; both
run every scenario the same way, `bun test <file> -t <name>` inside that
checkout, reading back the exit code, stdout and timing.

## ChaosAnswer to VariantOutput

Running one scenario produces a `ChaosAnswer`: `passed`, `exitCode`,
`durationMs`, `testsRun`, `expectCalls`, `timedOut`, `failure`, and
`cosRef` (the chief-of-staff commit actually used). `toOutput(answer,
latencyMs)` in `suites/cos-chaos/types.ts` turns that into the
`VariantOutput` Weigh scores: `output` holds the full `ChaosAnswer` so
checks can read any field, `extra` repeats its scalar fields flattened so
the report shows them per case without unpacking `output`, and `usage` is
a zero-token `Usage` with `provider: "local"`, `calls: 1`, `metered:
true`, and `latencyMs` set to how long the scenario actually took. There
is no model call to meter, so there are no tokens and no cost.

Checks in `suites/cos-chaos/checks.ts` then test `passed`, `timedOut`
against `budgetMs`, and `failure` against each scenario's `invariant`.

## Running it

```
bun src/cli.ts run suites/cos-chaos.ts
bun src/cli.ts report cos-chaos
bun src/cli.ts gate cos-chaos
```

`gate` exits 1 unless the live checkout clears the suite's `Gate` against
the pinned baseline. All three commands run locally; none of them publish
a run to the hub.
