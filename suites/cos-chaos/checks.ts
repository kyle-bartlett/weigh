import type { Check, Gate, VariantOutput } from "../../src/types.ts";
import type { ChaosAnswer, Scenario } from "./types.ts";

const out = (o: VariantOutput) => o.output as ChaosAnswer;

export const checks: Check[] = [
  {
    id: "scenario-holds",
    kind: "code",
    description: "The chaos test passed.",
    test: (_c, o) => out(o).passed,
  },
  {
    id: "selected-exactly-one",
    kind: "code",
    description:
      "Exactly one test ran, so a renamed or deleted scenario cannot pass silently.",
    test: (_c, o) => out(o).testsRun === 1,
  },
  {
    id: "within-budget",
    kind: "code",
    description: "The test did not time out and finished inside its budget.",
    test: (c, o) => {
      const a = out(o);
      return !a.timedOut && a.durationMs <= (c.input as Scenario).budgetMs;
    },
  },
  {
    id: "asserted-something",
    kind: "code",
    description:
      "The test made at least one assertion, so a test that runs but checks nothing cannot pass. " +
      "A missing assertion count fails closed rather than being excluded from the rate: bun omits " +
      'the "N expect() calls" summary line entirely when a test makes zero assertions, so treating ' +
      "that as unanswered would let a zero-assertion pass clear this check.",
    test: (_c, o) => {
      const calls = out(o).expectCalls;
      return calls !== null && calls > 0;
    },
  },
];

export const gate: Gate = {
  maxPassAllDrop: 0,
  noRegressionOn: checks.map((c) => c.id),
};
