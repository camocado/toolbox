import * as Array from "effect/Array";
import * as Effect from "effect/Effect";
import * as ChildProcess from "effect/process/ChildProcess";
import * as Subprocess from "@camocado/clikit/Subprocess";

/**
 * Every file under `root` that git doesn't ignore, from `root`, separated by
 * `/`: those it tracks, one deleted since included, and those not added yet.
 *
 * @internal
 */
export const keptIn = Effect.fn("GitFiles.keptIn")(function* (root: string) {
  const output = yield* Subprocess.output({
    command: ChildProcess.make(
      "git",
      // `-z`, or git quotes a name that isn't plain ASCII.
      ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
      { cwd: root },
    ),
    label: "git ls-files",
  });
  // A file in a merge conflict is listed once for each side.
  return Array.dedupe(output.split("\0").filter((file) => file !== ""));
});
