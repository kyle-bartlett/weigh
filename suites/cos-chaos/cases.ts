import { readFileSync } from "node:fs";
import { z } from "zod";
import type { Case } from "../../src/types.ts";
import type { Scenario } from "./types.ts";

const SCENARIOS_PATH = new URL("./scenarios.json", import.meta.url);

/** The chaos families chief-of-staff's failure-injection suite groups scenarios into. */
export const FAMILIES = [
  "crash-matrix",
  "concurrency",
  "kill-races",
  "storage-failure",
  "reconcile",
  "no-fallback",
] as const;

const ScenarioSchema = z.object({
  id: z.string().min(1),
  file: z.string().min(1),
  name: z.string().min(1),
  family: z.enum(FAMILIES),
  invariant: z.string().min(1),
  budgetMs: z.number().positive(),
});

/** Validates a raw scenario list and turns each entry into one Weigh Case. Exported so tests can
 *  exercise rejection (duplicate id, unknown family, missing field) without touching the real file. */
export function parseScenarios(list: unknown[]): Case[] {
  const seen = new Set<string>();
  const cases: Case[] = [];

  for (const [index, entry] of list.entries()) {
    const result = ScenarioSchema.safeParse(entry);
    if (!result.success) {
      throw new Error(
        `scenarios.json[${index}] is not a valid Scenario: ${result.error.message}`,
      );
    }
    const scenario: Scenario = result.data;
    if (seen.has(scenario.id)) {
      throw new Error(`scenarios.json has a duplicate id: ${scenario.id}`);
    }
    seen.add(scenario.id);
    cases.push({ id: scenario.id, input: scenario });
  }

  return cases;
}

/** Loads and validates suites/cos-chaos/scenarios.json, then returns one Case per scenario. */
export async function buildCases(): Promise<Case[]> {
  const raw = readFileSync(SCENARIOS_PATH, "utf-8");
  const parsed: unknown = JSON.parse(raw);
  const list = z.array(z.unknown()).parse(parsed);
  return parseScenarios(list);
}
