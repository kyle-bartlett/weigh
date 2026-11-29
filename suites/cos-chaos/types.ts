import type { Usage, VariantOutput } from "../../src/types.ts";

/**
 * One bun test file in chief-of-staff that injects a failure (a killed process, a timed-out
 * call, a malformed reply) and asserts the system recovers. `name` must be the exact bun test
 * title so the runner can select it; `file` is relative to the chief-of-staff checkout root.
 */
export interface Scenario {
  id: string;
  file: string;
  name: string;
  family: string;
  invariant: string;
  budgetMs: number;
}

/** The Case input: one scenario, run as-is against whichever chief-of-staff checkout a variant builds. */
export type ChaosInput = Scenario;

/** What one scenario run against one checkout produced. */
export interface ChaosAnswer {
  passed: boolean;
  exitCode: number | null;
  durationMs: number;
  testsRun: number;
  expectCalls: number | null;
  timedOut: boolean;
  failure: string | null;
  cosRef: string;
}

/** Turns a ChaosAnswer into the VariantOutput Weigh expects: the answer as output, its scalar
 *  fields repeated in `extra` for the report, and a zero-token local Usage carrying only latency. */
export function toOutput(
  answer: ChaosAnswer,
  latencyMs: number,
): VariantOutput {
  const usage: Usage = {
    inputTokens: 0,
    cacheReadTokens: 0,
    cacheCreationTokens: 0,
    outputTokens: 0,
    costUsd: 0,
    latencyMs,
    calls: 1,
    metered: true,
    provider: "local",
  };
  return {
    output: answer,
    usage,
    extra: {
      exitCode: answer.exitCode,
      durationMs: answer.durationMs,
      testsRun: answer.testsRun,
      expectCalls: answer.expectCalls,
      timedOut: answer.timedOut,
      failure: answer.failure,
      cosRef: answer.cosRef,
    },
  };
}
