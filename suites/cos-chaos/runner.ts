import { existsSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import type { Case, Variant, VariantOutput } from "../../src/types.ts";
import {
  toOutput,
  type ChaosAnswer,
  type ChaosInput,
  type Scenario,
} from "./types.ts";

/**
 * Runs one chaos scenario as `bun test <file> -t <anchored pattern>` inside a chief-of-staff
 * checkout and turns bun's own summary into a ChaosAnswer. Two checkouts: liveCheckout mirrors
 * the working tree into an isolated snapshot under data/ before every call, so the test process
 * never runs with the real chief-of-staff checkout as its cwd; pinnedCheckout materializes one
 * commit, once, under data/ so repeat runs cost nothing. Neither ever writes to the chief-of-staff
 * repository itself.
 */

const DATA_ROOT = join(import.meta.dir, "..", "..", "data", "cos-chaos");
const LIVE_SNAPSHOT_DIR = join(DATA_ROOT, "live-snapshot");
/** Extra time past a scenario's own budgetMs before the runner kills the process itself. bun's
 *  own --timeout already bounds the test body; this is the backstop for bun startup/teardown. */
const KILL_GRACE_MS = 10_000;

function sh(
  cmd: string[],
  opts: { cwd?: string } = {},
): { code: number; out: string } {
  const r = Bun.spawnSync(cmd, {
    cwd: opts.cwd,
    stdout: "pipe",
    stderr: "pipe",
  });
  return {
    code: r.exitCode,
    out: (r.stdout.toString() + r.stderr.toString()).trim(),
  };
}

/** Mirrors `source` into LIVE_SNAPSHOT_DIR (everything but .git history noise and node_modules,
 *  which is symlinked back read-from rather than copied) so the chaos test process never runs
 *  with `source` itself as its cwd. Re-synced on every call, so the snapshot always matches the
 *  live working tree at the moment the candidate variant runs. */
function materializeLiveSnapshot(source: string): string {
  mkdirSync(LIVE_SNAPSHOT_DIR, { recursive: true });
  const rsync = Bun.spawnSync(
    [
      "rsync",
      "-a",
      "--delete",
      "--exclude=node_modules",
      `${source}/`,
      `${LIVE_SNAPSHOT_DIR}/`,
    ],
    { stdout: "pipe", stderr: "pipe" },
  );
  if (rsync.exitCode !== 0) {
    throw new Error(
      `rsync of live checkout into ${LIVE_SNAPSHOT_DIR} failed: ${rsync.stderr.toString().slice(-500)}`,
    );
  }
  const nodeModulesLink = join(LIVE_SNAPSHOT_DIR, "node_modules");
  const sourceNodeModules = join(source, "node_modules");
  if (!existsSync(nodeModulesLink) && existsSync(sourceNodeModules)) {
    symlinkSync(sourceNodeModules, nodeModulesLink);
  }
  return LIVE_SNAPSHOT_DIR;
}

/** The real chief-of-staff checkout location. Read from (for `git archive` and the live rsync
 *  source) but never used as a test process's cwd — see materializeLiveSnapshot and pinnedCheckout. */
function resolveCosDir(): string {
  const dir =
    process.env.COS_CHECKOUT ?? join(homedir(), "wildcard", "chief-of-staff");
  if (!existsSync(dir)) {
    throw new Error(
      `chief-of-staff checkout not found at ${dir} (set COS_CHECKOUT)`,
    );
  }
  return dir;
}

export async function liveCheckout(): Promise<string> {
  return materializeLiveSnapshot(resolveCosDir());
}

/** Materializes `sha` into data/cos-chaos/checkouts/<sha>/ via `git archive | tar -x`, installs once,
 *  and marks it ready so a later call for the same sha is instant. Never touches the live checkout. */
export async function pinnedCheckout(sha: string): Promise<string> {
  const cos = resolveCosDir();
  const dir = join(DATA_ROOT, "checkouts", sha);
  const marker = join(dir, ".weigh-ready");
  if (existsSync(marker)) return dir;
  mkdirSync(dir, { recursive: true });
  const archive = Bun.spawnSync(["git", "-C", cos, "archive", sha], {
    stdout: "pipe",
    stderr: "pipe",
  });
  if (archive.exitCode !== 0) {
    throw new Error(
      `git archive ${sha} failed: ${archive.stderr.toString().slice(-500)}`,
    );
  }
  const tar = Bun.spawnSync(["tar", "-x", "-C", dir], {
    stdin: archive.stdout,
    stdout: "pipe",
    stderr: "pipe",
  });
  if (tar.exitCode !== 0) {
    throw new Error(
      `tar extract of ${sha} into ${dir} failed: ${tar.stderr.toString().slice(-500)}`,
    );
  }
  // Point BUN_TMPDIR at a directory under DATA_ROOT rather than relying on the OS default: some
  // sandboxes restrict access to the default temp directory, which otherwise fails bun install
  // with "EPERM accessing temporary directory" even though the install itself would succeed.
  const bunTmp = join(DATA_ROOT, "tmp");
  mkdirSync(bunTmp, { recursive: true });
  const install = Bun.spawnSync(["bun", "install", "--frozen-lockfile"], {
    cwd: dir,
    env: { ...Bun.env, BUN_TMPDIR: bunTmp },
    stdout: "pipe",
    stderr: "pipe",
  });
  if (install.exitCode !== 0) {
    throw new Error(
      `bun install failed in ${dir}: ${(install.stdout.toString() + install.stderr.toString()).slice(-500)}`,
    );
  }
  writeFileSync(marker, new Date().toISOString());
  return dir;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** The checkout's commit: `live:<sha>` when the directory has its own .git (liveCheckout's rsynced
 *  snapshot), otherwise the directory's own basename, which pinnedCheckout always names after the
 *  sha it materialized. Checked with existsSync first: `git -C dir rev-parse` would otherwise walk
 *  up to Weigh's own .git for a pinned checkout, which has none of its own (git archive drops it),
 *  and misreport Weigh's commit as the chief-of-staff one. */
function cosRefFor(dir: string): string {
  if (!existsSync(join(dir, ".git"))) return basename(dir);
  const r = sh(["git", "-C", dir, "rev-parse", "--short", "HEAD"]);
  return r.code === 0 ? `live:${r.out}` : basename(dir);
}

function tail(s: string, n = 600): string {
  return s.trim().slice(-n);
}

function parseBunOutput(
  output: string,
  exitCode: number | null,
  killed: boolean,
  budgetMs: number,
): Omit<ChaosAnswer, "durationMs" | "cosRef"> {
  if (killed) {
    return {
      passed: false,
      exitCode,
      testsRun: 0,
      expectCalls: null,
      timedOut: true,
      failure: `scenario exceeded its ${budgetMs}ms budget and was killed`,
    };
  }
  if (/matched 0 tests/.test(output)) {
    return {
      passed: false,
      exitCode,
      testsRun: 0,
      expectCalls: null,
      timedOut: false,
      failure: `selector matched zero tests: ${tail(output, 300)}`,
    };
  }
  const ran = output.match(/Ran (\d+) tests? across \d+ files?\.?/);
  if (!ran) {
    return {
      passed: false,
      exitCode,
      testsRun: 0,
      expectCalls: null,
      timedOut: false,
      failure: `no test summary in bun test output (exit ${exitCode}): ${tail(output)}`,
    };
  }
  const testsRun = Number(ran[1]);
  if (testsRun !== 1) {
    return {
      passed: false,
      exitCode,
      testsRun,
      expectCalls: null,
      timedOut: false,
      failure: `selector matched ${testsRun} tests, expected exactly 1`,
    };
  }
  const pass = Number(output.match(/^\s*(\d+) pass$/m)?.[1] ?? "0");
  const fail = Number(output.match(/^\s*(\d+) fail$/m)?.[1] ?? "0");
  const expectMatch = output.match(/(\d+) expect\(\) calls/);
  const expectCalls = expectMatch ? Number(expectMatch[1]) : null;
  const timedOut = /timed out after \d+ms/.test(output);
  const passed = exitCode === 0 && pass === 1 && fail === 0 && !timedOut;
  const failure = passed
    ? null
    : timedOut
      ? `test timed out: ${tail(output, 300)}`
      : `bun test reported ${fail} failing of ${testsRun} (exit ${exitCode}): ${tail(output)}`;
  return { passed, exitCode, testsRun, expectCalls, timedOut, failure };
}

async function runScenario(
  dir: string,
  scenario: Scenario,
): Promise<ChaosAnswer> {
  const cosRef = cosRefFor(dir);
  const pattern = `^${escapeRegExp(scenario.name)}$`;
  const start = performance.now();
  const child = Bun.spawn(
    [
      "bun",
      "test",
      scenario.file,
      "-t",
      pattern,
      "--timeout",
      String(scenario.budgetMs),
    ],
    { cwd: dir, stdout: "pipe", stderr: "pipe" },
  );
  let killed = false;
  const killer = setTimeout(() => {
    killed = true;
    child.kill("SIGKILL");
  }, scenario.budgetMs + KILL_GRACE_MS);
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  clearTimeout(killer);
  const durationMs = performance.now() - start;
  const parsed = parseBunOutput(
    stdout + stderr,
    exitCode,
    killed,
    scenario.budgetMs,
  );
  return { ...parsed, durationMs, cosRef };
}

/** A Weigh Variant that runs every scenario against whichever checkout `checkout()` returns. */
export function chaosVariant(
  name: string,
  description: string,
  checkout: () => Promise<string>,
): Variant {
  return {
    name,
    description,
    run: async (c: Case): Promise<VariantOutput> => {
      const scenario = c.input as ChaosInput;
      const start = performance.now();
      const dir = await checkout();
      const answer = await runScenario(dir, scenario);
      return toOutput(answer, performance.now() - start);
    },
  };
}
