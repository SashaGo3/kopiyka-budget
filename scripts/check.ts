#!/usr/bin/env bun
/**
 * Everything that guards a change, at once: the unit tests split across the machine's cores, both
 * typechecks, and the Swift notification-reader harness. Each job runs as its own process, so the
 * whole check takes about as long as its slowest job instead of the sum of them.
 *
 *   bun run check            everything
 *   bun run check --fast     tests only (sharded)
 *
 * Exit code is non-zero when any job fails; a failing job's output is printed in full, a passing
 * one's as a single line.
 */
import { cpus } from "node:os";
import { Glob } from "bun";

const root = new URL("..", import.meta.url).pathname;
const fast = process.argv.includes("--fast");

type Job = { name: string; cmd: string[]; cwd?: string };

// Test files, dealt round-robin into shards so slow and quick files spread evenly.
const files: string[] = [];
for (const dir of ["packages", "apps"]) {
  for await (const f of new Glob(`${dir}/**/*.test.{ts,tsx}`).scan({ cwd: root })) {
    if (!f.includes("node_modules")) files.push(f);
  }
}
files.sort();
const shards = Math.max(1, Math.min(files.length, cpus().length - (fast ? 0 : 3)));
const jobs: Job[] = [];
for (let i = 0; i < shards; i++) {
  const mine = files.filter((_, j) => j % shards === i);
  if (mine.length) jobs.push({ name: `tests ${i + 1}/${shards}`, cmd: ["bun", "test", ...mine.map((f) => `./${f}`)] });
}
if (!fast) {
  jobs.push({ name: "typecheck core", cmd: ["bunx", "tsc", "--noEmit", "-p", "packages/core"] });
  jobs.push({ name: "typecheck i18n", cmd: ["bunx", "tsc", "--noEmit", "-p", "packages/i18n"] });
  jobs.push({ name: "typecheck app", cmd: ["bun", "run", "typecheck"], cwd: "apps/mobile" });
  // The Swift reader only builds on a Mac with the toolchain; elsewhere it is skipped, not failed.
  if (Bun.which("swiftc")) jobs.push({ name: "payment-parse", cmd: ["sh", "-c", "swiftc -O main.swift ../../native/KPPaymentText.swift -o \"${TMPDIR:-/tmp}/kopiyka-payment-parse\" && \"${TMPDIR:-/tmp}/kopiyka-payment-parse\""], cwd: "apps/mobile/scripts/payment-parse" });
}

const started = performance.now();
const results = await Promise.all(jobs.map(async (job) => {
  const t0 = performance.now();
  const proc = Bun.spawn(job.cmd, { cwd: job.cwd ? root + job.cwd : root, stdout: "pipe", stderr: "pipe", env: { ...process.env, FORCE_COLOR: "0" } });
  const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  return { job, ok: code === 0, ms: performance.now() - t0, log: out + err };
}));

let failed = 0;
for (const r of results) {
  const secs = (r.ms / 1000).toFixed(1);
  // bun test prints its tally on stderr: "N pass" / "N fail".
  const tally = r.log.match(/(\d+) pass[\s\S]*?(\d+) fail/);
  console.log(`${r.ok ? "✓" : "✗"} ${r.job.name.padEnd(16)} ${secs.padStart(5)}s${tally ? `  ${tally[1]} pass, ${tally[2]} fail` : ""}`);
  if (!r.ok) { failed++; console.log(r.log.split("\n").map((l) => `    ${l}`).join("\n")); }
}
console.log(`\n${failed ? `${failed} of ${results.length} jobs failed` : `all ${results.length} jobs passed`} in ${((performance.now() - started) / 1000).toFixed(1)}s`);
process.exit(failed ? 1 : 0);
