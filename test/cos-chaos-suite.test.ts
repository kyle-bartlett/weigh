import { describe, expect, test } from "bun:test";
import { loadSuite } from "../src/cli.ts";

describe("cos-chaos suite", () => {
  test("loads as a valid suite", async () => {
    const suite = await loadSuite("suites/cos-chaos.ts");
    expect(suite.name).toBe("cos-chaos");
  });

  test("has 23 cases, one per real chief-of-staff chaos test", async () => {
    const suite = await loadSuite("suites/cos-chaos.ts");
    const cases = await suite.cases();
    expect(cases.length).toBe(23);
    expect(new Set(cases.map((c) => c.id)).size).toBe(23);
  });

  test("has two variants: baseline (pinned) and candidate (live)", async () => {
    const suite = await loadSuite("suites/cos-chaos.ts");
    expect(suite.variants.map((v) => v.name)).toEqual([
      "baseline",
      "candidate",
    ]);
    expect(suite.baseline).toBe("baseline");
    expect(suite.candidate).toBe("candidate");
  });

  test("has four checks", async () => {
    const suite = await loadSuite("suites/cos-chaos.ts");
    expect(suite.checks.length).toBe(4);
  });

  test("the gate names only real checks", async () => {
    const suite = await loadSuite("suites/cos-chaos.ts");
    const ids = new Set(suite.checks.map((c) => c.id));
    for (const id of suite.gate?.noRegressionOn ?? []) {
      expect(ids.has(id)).toBe(true);
    }
  });

  test("runs chaos scenarios one at a time: real processes race each other", async () => {
    const suite = await loadSuite("suites/cos-chaos.ts");
    expect(suite.concurrency).toBe(1);
  });

  test("inputText names the family, the test title and the invariant", async () => {
    const suite = await loadSuite("suites/cos-chaos.ts");
    const cases = await suite.cases();
    const first = cases[0];
    if (!first) throw new Error("expected at least one case");
    const text = suite.inputText?.(first);
    const scenario = first.input as {
      family: string;
      name: string;
      invariant: string;
    };
    expect(text).toContain(scenario.family);
    expect(text).toContain(scenario.name);
    expect(text).toContain(scenario.invariant);
  });
});
