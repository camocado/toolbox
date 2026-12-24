import type * as Array from "effect/Array";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as PackageManager from "../PackageManager.ts";
import type * as CommandsAtRoot from "./commandsAtRoot.ts";

const Projects = Schema.Struct({ path: Schema.String }).pipe(Schema.Array, Schema.fromJsonString);

/**
 * The folders in the JSON `pnpm ls` prints for a Repo's packages, however it was
 * run.
 *
 * @internal
 */
export const listedPackages = Effect.fnUntraced(function* (
  commands: CommandsAtRoot.CommandsAtRoot,
  command: Array.NonEmptyReadonlyArray<string>,
) {
  const output = yield* commands.output(command);
  const projects = yield* Schema.decodeEffect(Projects)(output).pipe(
    Effect.mapError(() =>
      PackageManager.UnexpectedOutput.make({ command: command.join(" "), output }),
    ),
  );
  return projects.map((project) => project.path);
});
