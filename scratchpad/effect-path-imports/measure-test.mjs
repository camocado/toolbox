// The test suite's wall time over N runs of `vp test` (build first, outside this), with Vitest's
// own split of where the time went. Usage: node measure-test.mjs <runs>
import { spawnSync } from "node:child_process";

const runs = Number(process.argv[2]);
const results = [];
for (let i = 0; i < runs; i++) {
  const start = process.hrtime.bigint();
  const r = spawnSync("vp", ["test"], { encoding: "utf8" });
  const ms = Number(process.hrtime.bigint() - start) / 1e6;
  const out = r.stdout + r.stderr;
  if (r.status !== 0) throw new Error(`exit ${r.status}:\n${out.slice(-2000)}`);
  const split = /Duration\s+\S+\s+\(([^)]*)\)/.exec(out)?.[1];
  const tests = /Tests\s+(\d+ passed[^\n]*)/.exec(out)?.[1];
  results.push({ ms, split, tests });
}
results.sort((a, b) => a.ms - b.ms);
for (const r of results) console.log(`${(r.ms / 1000).toFixed(2)}s  ${r.split}  ${r.tests}`);
console.log(`median=${(results[Math.floor(runs / 2)].ms / 1000).toFixed(2)}s over ${runs} runs`);
