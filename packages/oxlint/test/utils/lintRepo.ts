import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { expect, onTestFinished } from "@effect/vitest";

/** This package, as a Repo installs it: from its build in `dist/`. */
const packageDir = path.join(import.meta.dirname, "..", "..");

/**
 * What `vp lint` reports, one problem a line, in a throwaway Repo on the real
 * disk with `config` as its `vite.config.ts` and holding `files`, by path, in
 * order, as oxlint reports them in none. It has this package installed as
 * `@camocado/oxlint`, and goes when the test ends.
 */
export const lint = (config: string, files: Readonly<Record<string, string>>) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oxlint-repo-"));
  onTestFinished(() => fs.rmSync(dir, { recursive: true }));
  const write = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  write("package.json", JSON.stringify({ name: "repo", type: "module" }));
  write("vite.config.ts", config);
  for (const [file, text] of Object.entries(files)) write(file, text);
  fs.mkdirSync(path.join(dir, "node_modules", "@camocado"), { recursive: true });
  fs.symlinkSync(packageDir, path.join(dir, "node_modules", "@camocado", "oxlint"));
  fs.symlinkSync(
    fs.realpathSync(path.join(packageDir, "node_modules", "vite-plus")),
    path.join(dir, "node_modules", "vite-plus"),
  );
  const { status, stdout, stderr } = spawnSync("vp", ["lint", "-f", "unix", "packages", "apps"], {
    cwd: dir,
    encoding: "utf8",
  });
  const lines = stdout.split("\n").filter((line) => line !== "");
  const problems = lines.filter((line) => /^(?:packages|apps)\/[^:]+:\d+:\d+: /.test(line));
  // A run that failed to start prints why, wherever it prints it, and fails with no problem:
  // so every line but the problems is their count, and it fails only for them.
  expect({ status, stderr, rest: lines.filter((line) => !problems.includes(line)) }).toEqual({
    status: problems.length === 0 ? 0 : 1,
    stderr: "",
    rest:
      problems.length === 0
        ? []
        : [`${problems.length} problem${problems.length === 1 ? "" : "s"}`],
  });
  return problems.toSorted();
};
