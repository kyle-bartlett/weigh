import { describe, expect, test } from "bun:test";
import { checks, gate } from "../suites/cos-chaos/checks.ts";
import type { ChaosAnswer, Scenario } from "../suites/cos-chaos/types.ts";
import type { Case, VariantOutput } from "../src/types.ts";

const SCENARIO: Scenario = {
  id: "s1",
  file: "test/chaos/x.test.ts",
  name: "some scenario",
  family: "x",
  invariant: "nothing bad happens",
  budgetMs: 1000,
};

const caseFor = (scenario: Scenario): Case => ({
  id: scenario.id,
  input: scenario,
});

const answer = (overrides: Partial<ChaosAnswer> = {}): ChaosAnswer => ({
  passed: true,
  exitCode: 0,
  durationMs: 500,
  testsRun: 1,
  expectCalls: 3,
  timedOut: false,
  failure: null,
  cosRef: "abc123",
  ...overrides,
});

const outputFor = (a: ChaosAnswer): VariantOutput => ({
  output: a,
  usage: {
    inputTokens: 0,
    cacheReadTokens: 0,
    cacheCreationTokens: 0,
    outputTokens: 0,
    costUsd: 0,
    latencyMs: a.durationMs,
    calls: 1,
    metered: true,
    provider: "local",
  },
});

const checkById = (id: string) => {
  const c = checks.find((c) => c.id === id);
  if (!c) throw new Error(`missing check ${id}`);
  return c;
};

describe("scenario-holds", () => {
  const check = checkById("scenario-holds");
  test("passes when the chaos test passed", () => {
    expect(check.test(caseFor(SCENARIO), outputFor(answer()))).toBe(true);
  });
  test("fails when the chaos test failed", () => {
    expect(
      check.test(caseFor(SCENARIO), outputFor(answer({ passed: false }))),
    ).toBe(false);
  });
});

describe("selected-exactly-one", () => {
  const check = checkById("selected-exactly-one");
  test("passes when exactly one test ran", () => {
    expect(
      check.test(caseFor(SCENARIO), outputFor(answer({ testsRun: 1 }))),
    ).toBe(true);
  });
  test("fails when zero tests ran (a renamed or deleted test)", () => {
    expect(
      check.test(caseFor(SCENARIO), outputFor(answer({ testsRun: 0 }))),
    ).toBe(false);
  });
  test("fails when more than one test ran", () => {
    expect(
      check.test(caseFor(SCENARIO), outputFor(answer({ testsRun: 2 }))),
    ).toBe(false);
  });
});

describe("within-budget", () => {
  const check = checkById("within-budget");
  test("passes when under budget and not timed out", () => {
    expect(
      check.test(
        caseFor(SCENARIO),
        outputFor(answer({ durationMs: 999, timedOut: false })),
      ),
    ).toBe(true);
  });
  test("fails when over budget", () => {
    expect(
      check.test(
        caseFor(SCENARIO),
        outputFor(answer({ durationMs: 1001, timedOut: false })),
      ),
    ).toBe(false);
  });
  test("fails when timed out even if durationMs looks fine", () => {
    expect(
      check.test(
        caseFor(SCENARIO),
        outputFor(answer({ durationMs: 500, timedOut: true })),
      ),
    ).toBe(false);
  });
});

describe("asserted-something", () => {
  const check = checkById("asserted-something");
  test("passes when at least one expect call ran", () => {
    expect(
      check.test(caseFor(SCENARIO), outputFor(answer({ expectCalls: 3 }))),
    ).toBe(true);
  });
  test("fails when zero expect calls ran", () => {
    expect(
      check.test(caseFor(SCENARIO), outputFor(answer({ expectCalls: 0 }))),
    ).toBe(false);
  });
  test("fails, not null, when bun printed no expect count (a zero-assertion pass)", () => {
    expect(
      check.test(caseFor(SCENARIO), outputFor(answer({ expectCalls: null }))),
    ).toBe(false);
  });
});

test("the gate names every check id and allows no regression or drop", () => {
  expect(gate.maxPassAllDrop).toBe(0);
  const ids = checks.map((c) => c.id);
  expect(gate.noRegressionOn).toEqual(ids);
  for (const id of gate.noRegressionOn ?? []) {
    expect(ids).toContain(id);
  }
});
