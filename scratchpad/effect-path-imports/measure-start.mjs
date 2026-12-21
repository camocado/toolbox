// Cold start of a command: median, quartiles and range of wall time over N runs, then the
// modules one extra run loads. Usage: node measure-start.mjs <runs> <command> [args...]
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const [runsArg, command, ...args] = process.argv.slice(2);
const runs = Number(runsArg);
const run = (extra) => {
  const start = process.hrtime.bigint();
  const r = spawnSync(command, [...extra, ...args], { encoding: "utf8" });
  const ms = Number(process.hrtime.bigint() - start) / 1e6;
  if (r.status !== 0) throw new Error(`exit ${r.status}: ${r.stderr}`);
  return { ms, stderr: r.stderr };
};
run([]); // warm the disk cache
const times = Array.from({ length: runs }, () => run([]).ms).sort((a, b) => a - b);
const q = (p) => times[Math.round(p * (times.length - 1))].toFixed(0);
const hook = fileURLToPath(new URL("./count-hook.mjs", import.meta.url));
const modules = run(["--import", hook]).stderr.match(/MODULES .*/)?.[0];
console.log(
  `runs=${runs} median=${q(0.5)}ms p25=${q(0.25)} p75=${q(0.75)} min=${q(0)} max=${q(1)} ${modules}`,
);
