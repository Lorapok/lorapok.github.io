#!/usr/bin/env node
/**
 * On agent stop: if office host release is pending, run public smoke tests and
 * request a follow-up turn when they fail.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const marker = path.join(root, ".cursor", ".office-host-release-pending");

let input = "";
try {
  input = fs.readFileSync(0, "utf8");
} catch {
  input = "";
}

if (!fs.existsSync(marker)) {
  process.stdout.write(JSON.stringify({}));
  process.exit(0);
}

const script = path.join(root, "scripts", "office-host-smoke.sh");
let output = "";
let failed = false;
try {
  output = execFileSync("bash", [script], { encoding: "utf8", cwd: root, timeout: 60_000 });
} catch (error) {
  failed = true;
  output = String(error.stdout || error.stderr || error.message || "smoke script failed");
}

if (!failed) {
  try {
    fs.unlinkSync(marker);
  } catch {
    // ignore
  }
  process.stdout.write(JSON.stringify({}));
  process.exit(0);
}

const session = input ? JSON.parse(input) : {};
const loopHint = session.loop_count != null ? ` (loop ${session.loop_count})` : "";
process.stdout.write(
  JSON.stringify({
    followup_message:
      `Office host smoke tests still failing${loopHint}. Fix the issue, open/merge a PR, deploy dist+api to ChemiCloud, then re-run scripts/office-host-smoke.sh until it passes.\n\n${output.trim()}`.slice(
        0,
        4000,
      ),
  }),
);