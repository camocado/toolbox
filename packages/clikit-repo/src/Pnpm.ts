/**
 * pnpm, run through Vite+.
 *
 * @since 1.0.0
 */
import { Effect, Path, Schema } from "effect";
import * as Yaml from "effect/encoding/Yaml";
import { ChildProcess } from "effect/process";
import * as Draft from "@camocado/clikit/Draft";
import * as Subprocess from "@camocado/clikit/Subprocess";
import * as PackageManager from "./PackageManager.ts";

const Workspace = Schema.Struct({ packages: Schema.optional(Schema.Array(Schema.String)) });
const Projects = Schema.fromJsonString(Schema.Array(Schema.Struct({ path: Schema.String })));

/**
 * pnpm, run through Vite+: packages are listed by `vp pm ls`, installed by
 * `vp install`, and their patterns are those in `pnpm-workspace.yaml`.
 *
 * @category models
 * @since 1.0.0
 */
export const packageManager: PackageManager.PackageManager = {
  name: "pnpm",
  patterns: Effect.fn("Pnpm.patterns")(function* (root) {
    const draft = yield* Draft.Draft;
    const file = (yield* Path.Path).join(root, "pnpm-workspace.yaml");
    if (!(yield* draft.exists(file))) {
      return [];
    }
    const { packages = [] } = yield* Effect.fromResult(
      Yaml.parse(yield* draft.readFileString(file)),
    ).pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(Workspace)),
      Effect.mapError(
        (error) => new PackageManager.InvalidWorkspace({ path: file, issue: error.message }),
      ),
    );
    return packages;
  }),
  packages: Effect.fn("Pnpm.packages")(function* (root) {
    // `vp ls` in full: a Repo's own `vp`, first on the path under `vpr`, has no short form.
    const args = ["pm", "ls", "-r", "--only-projects", "--json"];
    const label = `vp ${args.join(" ")}`;
    const output = yield* Subprocess.output({
      command: ChildProcess.make("vp", args, { cwd: root }),
      label,
    });
    const projects = yield* Schema.decodeEffect(Projects)(output).pipe(
      Effect.mapError(() => new PackageManager.UnexpectedOutput({ command: label, output })),
    );
    return projects.map((project) => project.path);
  }),
  install: (root) =>
    Subprocess.run({
      command: ChildProcess.make("vp", ["install"], { cwd: root }),
      label: "vp install",
    }),
  exec: (root, tool) => ChildProcess.make("pnpm", ["exec", ...tool], { cwd: root }),
};
