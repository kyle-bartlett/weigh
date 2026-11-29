import { describe, expect, test } from "bun:test";
import {
  buildCases,
  FAMILIES,
  parseScenarios,
} from "../suites/cos-chaos/cases.ts";
import type { Scenario } from "../suites/cos-chaos/types.ts";

const valid: Scenario = {
  id: "s1",
  file: "test/chaos/x.test.ts",
  name: "some scenario",
  family: "crash-matrix",
  invariant: "nothing bad happens",
  budgetMs: 1000,
};

describe("buildCases", () => {
  test("builds one case per scenario in scenarios.json", async () => {
    const cases = await buildCases();
    expect(cases.length).toBe(23);
  });

  test("every case id is unique and equals its scenario's id", async () => {
    const cases = await buildCases();
    const ids = cases.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of cases) {
      expect(c.id).toBe((c.input as Scenario).id);
    }
  });

  test("every known family is present", async () => {
    const cases = await buildCases();
    const present = new Set(cases.map((c) => (c.input as Scenario).family));
    for (const family of FAMILIES) {
      expect(present.has(family)).toBe(true);
    }
  });
});

describe("parseScenarios validation", () => {
  test("rejects a duplicate id", () => {
    expect(() => parseScenarios([valid, { ...valid }])).toThrow(/duplicate id/);
  });

  test("rejects an unknown family", () => {
    expect(() =>
      parseScenarios([{ ...valid, family: "not-a-real-family" }]),
    ).toThrow();
  });

  test("rejects an entry missing a required field", () => {
    const { budgetMs, ...missingBudget } = valid;
    void budgetMs;
    expect(() => parseScenarios([missingBudget])).toThrow();
  });

  test("accepts a well-formed scenario", () => {
    const cases = parseScenarios([valid]);
    expect(cases).toEqual([{ id: "s1", input: valid }]);
  });
});
