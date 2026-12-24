import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as PackageManager from "../PackageManager.ts";
import * as CommandsAtRoot from "./commandsAtRoot.ts";

const Projects = Schema.Struct({ path: Schema.String }).pipe(Schema.Array, Schema.fromJsonString);

/**
 * The folders in the JSON `pnpm ls` prints for a Repo's packages, however it was
 * run.
 *
 * @internal
 */
export const listedPackages = Effect.fnUntraced(function* (
  commands: CommandsAtRoot.CommandsAtRoot,
  ls: CommandsAtRoot.Command,
) {
  const output = yield* commands.output(ls);
  const projects = yield* Schema.decodeEffect(Projects)(output).pipe(
    Effect.mapError(() =>
      PackageManager.UnexpectedOutput.make({ command: CommandsAtRoot.nameOf(ls), output }),
    ),
  );
  return projects.map((project) => project.path);
});
