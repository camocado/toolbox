import * as ChildProcess from "node:child_process";
import * as Fs from "node:fs";
import * as Os from "node:os";
import * as Path from "node:path";
import { expect, it } from "@effect/vitest";

/**
 * The stub a CLI's bin runs, as repokit's build template has it, run by Node
 * in a package with no build beside it, as after a fresh clone.
 */

it("with no build, exits 1 naming the package and vpr build", () => {
  const dir = Fs.mkdtempSync(Path.join(Os.tmpdir(), "repokit-stub-"));
  try {
    const stub = Path.join(dir, "bin", "bin.mjs");
    Fs.mkdirSync(Path.dirname(stub));
    Fs.writeFileSync(Path.join(dir, "package.json"), '{ "name": "@acme/tool" }');
    Fs.copyFileSync(new URL("../templates/build/bin.mjs", import.meta.url), stub);
    const ran = ChildProcess.spawnSync(process.execPath, [stub, "--help"], { encoding: "utf8" });
    expect({ status: ran.status, stdout: ran.stdout, stderr: ran.stderr }).toEqual({
      status: 1,
      stdout: "",
      stderr: "ERROR\n  @acme/tool isn't built: run vpr build\n",
    });
  } finally {
    Fs.rmSync(dir, { recursive: true, force: true });
  }
});
