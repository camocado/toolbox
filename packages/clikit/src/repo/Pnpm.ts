/**
 * pnpm. A Repo on Vite+ can use `VitePlus.pnpm`, which runs it through `vp`.
 *
 * @since 1.0.0
 */
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";
import * as Predicate from "effect/Predicate";
import * as Record from "effect/Record";
import * as Schema from "effect/Schema";
import * as Yaml from "effect/encoding/Yaml";
import * as ChildProcess from "effect/process/ChildProcess";
import * as Draft from "../Draft.ts";
import { listedPackages } from "../internal/pnpmPackages.ts";
import * as Subprocess from "../Subprocess.ts";
import * as PackageManager from "./PackageManager.ts";

// An empty file, and an empty field in one, are null in YAML; pnpm takes both.
const Workspace = Schema.NullOr(
  Schema.Struct({ packages: Schema.String.pipe(Schema.Array, Schema.NullOr, Schema.optionalKey) }),
);
const Catalog = Schema.NullOr(Schema.Record(Schema.String, Schema.String));
const WithCatalogs = Schema.NullOr(
  Schema.Struct({
    catalog: Schema.optionalKey(Catalog),
    catalogs: Schema.Record(Schema.String, Catalog).pipe(Schema.NullOr, Schema.optionalKey),
  }),
);
const WithOverrides = Schema.NullOr(
  Schema.Struct({
    overrides: Schema.Record(Schema.String, Schema.String).pipe(Schema.NullOr, Schema.optionalKey),
  }),
);

const workspaceFile = (root: string) =>
  Effect.map(Path.Path, (path) => path.join(root, "pnpm-workspace.yaml"));

/** What `schema` reads of the workspace file at `root`; null without one, as for an empty one. */
const readWorkspace = Effect.fnUntraced(function* <A>(root: string, schema: Schema.Decoder<A>) {
  const draft = yield* Draft.Draft;
  const file = yield* workspaceFile(root);
  if (!(yield* draft.exists(file))) {
    return null;
  }
  const text = yield* draft.readFileString(file);
  return yield* Effect.fromResult(Yaml.parse(text)).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(schema)),
    Effect.mapError((error) =>
      PackageManager.InvalidWorkspace.make({ path: file, issue: error.message }),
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
      entries: Record.filter(all, Predicate.isNotNull),
    };
  }),
  overrides: Effect.fn("Pnpm.overrides")(function* (root) {
    const workspace = yield* readWorkspace(root, WithOverrides);
    return { file: yield* workspaceFile(root), entries: workspace?.overrides ?? {} };
  }),
  packages: (root) => listedPackages(root, ["pnpm", "ls", "-r", "--depth", "-1", "--json"]),
  install: (root) =>
    Subprocess.run({
      command: ChildProcess.make("pnpm", ["install"], { cwd: root }),
      label: "pnpm install",
    }),
  exec: (root, tool) => ChildProcess.make("pnpm", ["exec", ...tool], { cwd: root }),
};
