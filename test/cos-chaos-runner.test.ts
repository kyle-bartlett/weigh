import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { chaosVariant, liveCheckout } from "../suites/cos-chaos/runner.ts";
import type { Scenario } from "../suites/cos-chaos/types.ts";
import type { Case } from "../src/types.ts";

/**
 * A hermetic fixture checkout: two trivial bun test files, no .git, no dependencies. chaosVariant
 * is given a checkout() that returns this directory directly, so no real chief-of-staff checkout
 * or model call is ever involved.
 */

const dirs: string[] = [];

function fixtureDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "weigh-cos-chaos-"));
  dirs.push(dir);
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({ name: "fixture", type: "module" }),
  );
  writeFileSync(
    join(dir, "chaos.test.ts"),
    `import { expect, test } from "bun:test";
test("ok test", () => {
  expect(1 + 1).toBe(2);
});
test("bad test", () => {
  expect(1 + 1).toBe(3);
});
test("slow test", async () => {
  await new Promise((r) => setTimeout(r, 2000));
});
test("no assert test", () => {
  const x = 1 + 1;
});
`,
  );
  writeFileSync(
    join(dir, "dup.test.ts"),
    `import { expect, test } from "bun:test";
test("duplicate title test", () => {
  expect(true).toBe(true);
});
test("duplicate title test", () => {
  expect(true).toBe(true);
});
`,
  );
  return dir;
}

afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

function scenario(over: Partial<Scenario>): Scenario {
  return {
    id: "fixture-scenario",
    file: "chaos.test.ts",
    name: "ok test",
    family: "fixture",
    invariant: "n/a",
    budgetMs: 5000,
    ...over,
  };
}

async function run(dir: string, s: Scenario) {
  const variant = chaosVariant("fixture", "fixture variant", async () => dir);
  const c: Case = { id: s.id, input: s };
  return variant.run(c);
}

describe("chaosVariant", () => {
  test("pass: one matching test that passes", async () => {
    const dir = fixtureDir();
    const out = await run(dir, scenario({ name: "ok test" }));
    const a = out.output as Record<string, unknown>;
    expect(a.passed).toBe(true);
    expect(a.exitCode).toBe(0);
    expect(a.testsRun).toBe(1);
    expect(a.expectCalls).toBe(1);
    expect(a.timedOut).toBe(false);
    expect(a.failure).toBeNull();
    expect(a.cosRef).toBe(basename(dir));
    expect(out.usage.provider).toBe("local");
    expect(out.usage.metered).toBe(true);
  });

  test("fail: one matching test that fails an expect", async () => {
    const dir = fixtureDir();
    const out = await run(dir, scenario({ name: "bad test" }));
    const a = out.output as Record<string, unknown>;
    expect(a.passed).toBe(false);
    expect(a.exitCode).not.toBe(0);
    expect(a.testsRun).toBe(1);
    expect(a.timedOut).toBe(false);
    expect(typeof a.failure).toBe("string");
  });

  test("zero-match: selector matches nothing", async () => {
    const dir = fixtureDir();
    const out = await run(dir, scenario({ name: "no such test exists" }));
    const a = out.output as Record<string, unknown>;
    expect(a.passed).toBe(false);
    expect(a.testsRun).toBe(0);
    expect(a.expectCalls).toBeNull();
    expect(a.timedOut).toBe(false);
    expect(a.failure as string).toContain("zero tests");
  });

  test("multi-match: selector matches more than one test", async () => {
    const dir = fixtureDir();
    const out = await run(
      dir,
      scenario({ file: "dup.test.ts", name: "duplicate title test" }),
    );
    const a = out.output as Record<string, unknown>;
    expect(a.passed).toBe(false);
    expect(a.testsRun).toBe(2);
    expect(a.failure as string).toContain("matched 2 tests");
  });

  test("timeout: a test slower than its budget", async () => {
    const dir = fixtureDir();
    const out = await run(dir, scenario({ name: "slow test", budgetMs: 200 }));
    const a = out.output as Record<string, unknown>;
    expect(a.passed).toBe(false);
    expect(a.testsRun).toBe(1);
    expect(a.timedOut).toBe(true);
    expect(a.failure as string).toContain("timed out");
  }, 10_000);

  test("zero-assertion pass: bun omits the expect() calls line entirely", async () => {
    const dir = fixtureDir();
    const out = await run(dir, scenario({ name: "no assert test" }));
    const a = out.output as Record<string, unknown>;
    expect(a.passed).toBe(true);
    expect(a.testsRun).toBe(1);
    expect(a.expectCalls).toBeNull();
  });
});

describe("liveCheckout", () => {
  test("materializes an isolated snapshot, never the source checkout itself", async () => {
    const src = mkdtempSync(join(tmpdir(), "weigh-cos-chaos-live-src-"));
    dirs.push(src);
    writeFileSync(join(src, "marker.txt"), "original");
    const prevEnv = process.env.COS_CHECKOUT;
    process.env.COS_CHECKOUT = src;
    try {
      const dir = await liveCheckout();
      expect(dir).not.toBe(src);
      expect(readFileSync(join(dir, "marker.txt"), "utf-8")).toBe("original");
      writeFileSync(join(dir, "marker.txt"), "mutated inside the snapshot");
      expect(readFileSync(join(src, "marker.txt"), "utf-8")).toBe("original");
    } finally {
      if (prevEnv === undefined) delete process.env.COS_CHECKOUT;
      else process.env.COS_CHECKOUT = prevEnv;
    }
  });
});
