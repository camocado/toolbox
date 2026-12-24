/**
 * pnpm. A Repo on Vite+ can use `VitePlus.pnpm`, which runs it through `vp`.
 *
 * @since 1.0.0
 */
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Predicate from "effect/Predicate";
import * as Record from "effect/Record";
import * as Schema from "effect/Schema";
import type * as Stdio from "effect/Stdio";
import * as Yaml from "effect/encoding/Yaml";
import * as ChildProcess from "effect/process/ChildProcess";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as CliKit from "../CliKit.ts";
import * as Draft from "../Draft.ts";
import { listedPackages } from "./internal/pnpmPackages.ts";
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

/** What `schema` reads of the workspace file; null without one, as for an empty one. */
const readWorkspace = Effect.fnUntraced(function* <A>(file: string, schema: Schema.Decoder<A>) {
  const draft = yield* Draft.Draft;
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

const NAME = "pnpm";

const make = Effect.gen(function* () {
  const root = yield* CliKit.Root;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const processes = yield* Effect.context<ChildProcessSpawner.ChildProcessSpawner | Stdio.Stdio>();
  const file = path.join(root, "pnpm-workspace.yaml");

  return PackageManager.PackageManager.of({
    name: NAME,
    patterns: readWorkspace(file, Workspace).pipe(
      Effect.map((workspace) => workspace?.packages ?? []),
      Effect.withSpan("Pnpm.patterns"),
    ),
    catalogs: readWorkspace(file, WithCatalogs).pipe(
      Effect.map((workspace) => {
        const all = { default: workspace?.catalog ?? null, ...workspace?.catalogs };
        return { file, entries: Record.filter(all, Predicate.isNotNull) };
      }),
      Effect.withSpan("Pnpm.catalogs"),
    ),
    overrides: readWorkspace(file, WithOverrides).pipe(
      Effect.map((workspace) => ({ file, entries: workspace?.overrides ?? {} })),
      Effect.withSpan("Pnpm.overrides"),
    ),
    packages: listedPackages(root, ["pnpm", "ls", "-r", "--depth", "-1", "--json"]).pipe(
      Effect.provideContext(processes),
    ),
    install: Subprocess.run({
      command: ChildProcess.make("pnpm", ["install"], { cwd: root }),
      label: "pnpm install",
    }).pipe(Effect.provideContext(processes)),
    isInstalled: Effect.fn("Pnpm.isInstalled")((tool) =>
      fs.exists(path.join(root, "node_modules", ".bin", tool)),
    ),
    exec: Effect.fn("Pnpm.exec")(function* (tool) {
      const args = ["exec", ...tool];
      const label = ["pnpm", ...args].join(" ");
      const command = ChildProcess.make("pnpm", args, { cwd: root });
      const { output, exitCode } = yield* Subprocess.outputAndExitCode({ command, label });
      return { command: label, output, exitCode } satisfies PackageManager.Ran;
    }, Effect.provideContext(processes)),
  });
});

/**
 * pnpm: its Workspace patterns, catalogs and overrides are those in
 * `pnpm-workspace.yaml`.
 *
 * @category models
 * @since 1.0.0
 */
export const packageManager: PackageManager.Definition = {
  name: NAME,
  files: ["pnpm-workspace.yaml", "pnpm-lock.yaml"],
  layer: Layer.effect(PackageManager.PackageManager, make),
};
