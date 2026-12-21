import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as ChildProcess from "effect/process/ChildProcess";
import * as PackageManager from "../repo/PackageManager.ts";
import * as Subprocess from "../Subprocess.ts";

const Projects = Schema.Struct({ path: Schema.String }).pipe(Schema.Array, Schema.fromJsonString);

/**
 * The folders in the JSON `pnpm ls` prints for a Repo's packages, however it was
 * run.
 *
 * @internal
 */
export const listedPackages = Effect.fnUntraced(function* (
  root: string,
  command: readonly [string, ...Array<string>],
) {
  const [tool, ...args] = command;
  const label = command.join(" ");
  const output = yield* Subprocess.output({
    command: ChildProcess.make(tool, args, { cwd: root }),
    label,
  });
  const projects = yield* Schema.decodeEffect(Projects)(output).pipe(
    Effect.mapError(() => PackageManager.UnexpectedOutput.make({ command: label, output })),
  );
  return projects.map((project) => project.path);
});
