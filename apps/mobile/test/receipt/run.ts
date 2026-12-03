import { copyFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const swiftc = Bun.which("swiftc");
if (!swiftc) { console.log("receipt parser: skipped (no swiftc)"); process.exit(0); }

const dir = mkdtempSync(join(tmpdir(), "kp-receipt-"));
copyFileSync(join(import.meta.dir, "ParseTests.swift"), join(dir, "main.swift"));
const build = Bun.spawnSync([swiftc, join(dir, "main.swift"), join(ROOT, "native/KPReceiptParse.swift"), "-o", join(dir, "run")], { stderr: "pipe" });
if (build.exitCode !== 0) { console.error(build.stderr.toString()); process.exit(1); }
const run = Bun.spawnSync([join(dir, "run")], { stdout: "pipe" });
const out = run.stdout.toString().trim();
console.log(`receipt parser: ${out}`);
process.exit(out === "OK" && run.exitCode === 0 ? 0 : 1);
