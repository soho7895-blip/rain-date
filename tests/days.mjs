// The example is built around today's date. This runs the tests as if it were each of the
// next 28 days, east and west of Greenwich, so that no weekday or month end breaks it.
import { spawnSync } from "node:child_process";

const FILES = ["order", "planner", "desk", "make"].map(name => `tests/${name}.test.mjs`);
let failed = 0;
for (const TZ of ["Asia/Seoul", "America/Los_Angeles"]) {
  for (let days = 1; days <= 28; days++) {
    const run = spawnSync(process.execPath, ["--import", "./tests/shift-clock.mjs", "--test", ...FILES], { encoding: "utf8", env: { ...process.env, TZ, SHIFT_DAYS: String(days) } });
    if (run.status === 0) continue;
    failed++;
    console.log(`${days} days from now, ${TZ}:\n${run.stdout.split("\n").filter(line => line.startsWith("not ok")).join("\n")}`);
  }
}
console.log(failed ? `${failed} days fail.` : "Every day passes.");
process.exitCode = failed ? 1 : 0;
