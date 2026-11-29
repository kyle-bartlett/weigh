/**
 * cos-chaos: chief-of-staff's failure-injection bun tests (a killed process, a timed-out call, a
 * malformed reply), run as gated Weigh cases. No model call is made by this suite; each case
 * drives `bun test <file> -t <name>` inside a chief-of-staff checkout and scores the exit code,
 * timing and assertion count. See docs/suites/cos-chaos.md for the full shape.
 */

import type { Suite } from "../src/types.ts";
import { buildCases } from "./cos-chaos/cases.ts";
import { checks, gate } from "./cos-chaos/checks.ts";
import {
  chaosVariant,
  liveCheckout,
  pinnedCheckout,
} from "./cos-chaos/runner.ts";
import type { ChaosInput } from "./cos-chaos/types.ts";

const PINNED_SHA = "888ceb4c84649b97493e4bd2012e18a3ed8e61b4";

const suite: Suite = {
  name: "cos-chaos",
  description:
    "Every chief-of-staff chaos scenario in suites/cos-chaos/scenarios.json, run through bun test inside two checkouts. " +
    `Baseline pins chief-of-staff to commit ${PINNED_SHA}, a fixed reference point. ` +
    "Candidate is chief-of-staff's live working tree, so a regression there shows up as a candidate drop against the pinned baseline. " +
    "No LLM call is made; checks are the test's exit code, assertion count and whether it finished inside its budget.",
  cases: buildCases,
  inputText: (c) => {
    const i = c.input as ChaosInput;
    return `[${i.family}] ${i.name}\nInvariant: ${i.invariant}`;
  },
  variants: [
    chaosVariant(
      "baseline",
      `Chief of staff pinned to commit ${PINNED_SHA}, materialized once under data/cos-chaos/checkouts/ and never touched by the live checkout.`,
      () => pinnedCheckout(PINNED_SHA),
    ),
    chaosVariant(
      "candidate",
      "Chief of staff's live working tree, read directly from the checkout.",
      liveCheckout,
    ),
  ],
  checks,
  baseline: "baseline",
  candidate: "candidate",
  gate,
  concurrency: 1,
};

export default suite;
