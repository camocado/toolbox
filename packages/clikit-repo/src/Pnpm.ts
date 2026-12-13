/**
 * pnpm. A Repo on Vite+ can use `VitePlus.pnpm`, which runs it through `vp`.
 *
 * @since 1.0.0
 */
import { Effect, Path, Schema } from "effect";
import * as Yaml from "effect/encoding/Yaml";
import { ChildProcess } from "effect/process";
import * as Draft from "@camocado/clikit/Draft";
import * as Subprocess from "@camocado/clikit/Subprocess";
import * as PackageManager from "./PackageManager.ts";

// An empty file, and an empty `packages:`, are null in YAML; pnpm takes both.
const Workspace = Schema.NullOr(
  Schema.Struct({ packages: Schema.optionalKey(Schema.NullOr(Schema.Array(Schema.String))) }),
);
const Projects = Schema.fromJsonString(Schema.Array(Schema.Struct({ path: Schema.String })));

/**
 * The folders in the JSON `pnpm ls` prints for a Repo's packages, however it was
 * run.
 *
 * @category decoding
 * @since 1.0.0
 */
export const listed = Effect.fnUntraced(function* (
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
    Effect.mapError(() => new PackageManager.UnexpectedOutput({ command: label, output })),
  );
  return projects.map((project) => project.path);
});

/**
 * pnpm: its Workspace patterns are those in `pnpm-workspace.yaml`.
 *
 * @category models
 * @since 1.0.0
 */
export const packageManager: PackageManager.PackageManager = {
  name: "pnpm",
  files: ["pnpm-workspace.yaml", "pnpm-lock.yaml"],
  patterns: Effect.fn("Pnpm.patterns")(function* (root) {
    const draft = yield* Draft.Draft;
    const file = (yield* Path.Path).join(root, "pnpm-workspace.yaml");
    if (!(yield* draft.exists(file))) {
      return [];
    }
    const workspace = yield* Effect.fromResult(Yaml.parse(yield* draft.readFileString(file))).pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(Workspace)),
      Effect.mapError(
        (error) => new PackageManager.InvalidWorkspace({ path: file, issue: error.message }),
      ),
    );
    return workspace?.packages ?? [];
  }),
  packages: (root) => listed(root, ["pnpm", "ls", "-r", "--depth", "-1", "--json"]),
  install: (root) =>
    Subprocess.run({
      command: ChildProcess.make("pnpm", ["install"], { cwd: root }),
      label: "pnpm install",
    }),
  exec: (root, tool) => ChildProcess.make("pnpm", ["exec", ...tool], { cwd: root }),
};
