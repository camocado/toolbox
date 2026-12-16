// rk writes and keeps this file. A clean build and its compiler run form one task.
import { spawnSync } from "node:child_process";
import { rmSync } from "node:fs";

const compiler = process.argv[2];
if (compiler !== "tsc" && compiler !== "tsrs") {
  throw new Error("Pass the Repo's compiler, tsc or tsrs.");
}

rmSync(new URL("./dist", import.meta.url), { recursive: true, force: true });
const result = spawnSync(compiler, ["-b", "tsconfig.build.json"], {
  cwd: new URL(".", import.meta.url),
  stdio: "inherit",
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
