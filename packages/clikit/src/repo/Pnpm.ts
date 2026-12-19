/**
 * pnpm. A Repo on Vite+ can use `VitePlus.pnpm`, which runs it through `vp`.
 *
 * @since 1.0.0
 */
import { Effect, Path, Schema } from "effect";
import * as Yaml from "effect/encoding/Yaml";
import { ChildProcess } from "effect/process";
import * as Draft from "../Draft.ts";
import * as Subprocess from "../Subprocess.ts";
import * as PackageManager from "./PackageManager.ts";

// An empty file, and an empty field in one, are null in YAML; pnpm takes both.
const Workspace = Schema.NullOr(
  Schema.Struct({ packages: Schema.optionalKey(Schema.NullOr(Schema.Array(Schema.String))) }),
);
const Catalog = Schema.NullOr(Schema.Record(Schema.String, Schema.String));
const WithCatalogs = Schema.NullOr(
  Schema.Struct({
    catalog: Schema.optionalKey(Catalog),
    catalogs: Schema.optionalKey(Schema.NullOr(Schema.Record(Schema.String, Catalog))),
  }),
);
const WithOverrides = Schema.NullOr(
  Schema.Struct({
    overrides: Schema.optionalKey(Schema.NullOr(Schema.Record(Schema.String, Schema.String))),
  }),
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

const workspaceFile = (root: string) =>
  Effect.map(Path.Path, (path) => path.join(root, "pnpm-workspace.yaml"));

/** What `schema` reads of the workspace file at `root`; null without one, as for an empty one. */
const readWorkspace = Effect.fnUntraced(function* <A>(root: string, schema: Schema.Decoder<A>) {
  const draft = yield* Draft.Draft;
  const file = yield* workspaceFile(root);
  if (!(yield* draft.exists(file))) {
    return null;
  }
  return yield* Effect.fromResult(Yaml.parse(yield* draft.readFileString(file))).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(schema)),
    Effect.mapError(
      (error) => new PackageManager.InvalidWorkspace({ path: file, issue: error.message }),
    ),
  );
});

/**
 * pnpm: its Workspace patterns, catalogs and overrides are those in
 * `pnpm-workspace.yaml`.
 *
 * @category models
 * @since 1.0.0
 */
export const packageManager: PackageManager.PackageManager = {
  name: "pnpm",
  files: ["pnpm-workspace.yaml", "pnpm-lock.yaml"],
  patterns: Effect.fn("Pnpm.patterns")(function* (root) {
    return (yield* readWorkspace(root, Workspace))?.packages ?? [];
  }),
  catalogs: Effect.fn("Pnpm.catalogs")(function* (root) {
    const workspace = yield* readWorkspace(root, WithCatalogs);
    const all = { default: workspace?.catalog ?? null, ...workspace?.catalogs };
    return {
      file: yield* workspaceFile(root),
      entries: Object.fromEntries(
        Object.entries(all).flatMap(([name, catalog]) =>
          catalog === null ? [] : [[name, catalog]],
        ),
      ),
    };
  }),
  overrides: Effect.fn("Pnpm.overrides")(function* (root) {
    const workspace = yield* readWorkspace(root, WithOverrides);
    return { file: yield* workspaceFile(root), entries: workspace?.overrides ?? {} };
  }),
  packages: (root) => listed(root, ["pnpm", "ls", "-r", "--depth", "-1", "--json"]),
  install: (root) =>
    Subprocess.run({
      command: ChildProcess.make("pnpm", ["install"], { cwd: root }),
      label: "pnpm install",
    }),
  exec: (root, tool) => ChildProcess.make("pnpm", ["exec", ...tool], { cwd: root }),
};
