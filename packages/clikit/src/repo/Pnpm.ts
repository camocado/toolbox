/**
 * pnpm, and what an override of its comes to. A Repo on Vite+ can use
 * `VitePlus.pnpm`, which runs it through `vp`.
 *
 * @since 1.0.0
 */
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Predicate from "effect/Predicate";
import * as Record from "effect/Record";
import * as Schema from "effect/Schema";
import * as Yaml from "effect/encoding/Yaml";
import * as CliKit from "../CliKit.ts";
import * as Draft from "../Draft.ts";
import { commandsAtRoot } from "./internal/commandsAtRoot.ts";
import { listedPackages } from "./internal/pnpmPackages.ts";
import type * as PackageJson from "./PackageJson.ts";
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
  const commands = yield* commandsAtRoot;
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
    packages: listedPackages(commands, ["pnpm", "ls", "-r", "--depth", "-1", "--json"]).pipe(
      Effect.withSpan("Pnpm.packages"),
    ),
    install: commands.run(["pnpm", "install"]).pipe(Effect.withSpan("Pnpm.install")),
    isInstalled: Effect.fn("Pnpm.isInstalled")((tool) =>
      fs.exists(path.join(root, "node_modules", ".bin", tool)),
    ),
    exec: Effect.fn("Pnpm.exec")((tool) => commands.outputAndExitCode(["pnpm", "exec", ...tool])),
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

const CATALOG = "catalog:";

/**
 * The specifier an override comes to, such as `8.1.0`: its own, or what the
 * catalog or the root's dependency it names has.
 *
 * **Details**
 *
 * It is none when what it names has no such entry, which pnpm refuses to install.
 *
 * `catalog:tooling` is what the `tooling` catalog lists for the package
 * overridden, and `catalog:` what the default one does. `$effect` is what the
 * root asks for `effect` at, in `optionalDependencies`, `dependencies` or
 * `devDependencies`, the first that lists it. When that is a catalog's, it is
 * the catalog's entry for the package overridden, not for `effect`.
 *
 * **Example** (An override that names a catalog)
 *
 * ```ts
 * import * as Pnpm from "@camocado/clikit/repo/Pnpm"
 *
 * const vite = Pnpm.resolveOverride({
 *   name: "vite",
 *   specifier: "catalog:tooling",
 *   catalogs: { entries: { tooling: { vite: "8.1.0" } } },
 *   root: {}
 * })
 * // => Option.some("8.1.0")
 * ```
 *
 * @category getters
 * @since 1.0.0
 */
export const resolveOverride = (options: {
  /** The package overridden: `vite`, for an override of `vite@*` or `other>vite`. */
  readonly name: string;
  /** What the override forces, as `PackageManager`'s `overrides` gives it. */
  readonly specifier: string;
  /** The Repo's catalogs, as `PackageManager` gives them. */
  readonly catalogs: Pick<PackageManager.Catalogs, "entries">;
  /** The root's `package.json`. */
  readonly root: PackageJson.PackageJson;
}): Option.Option<string> => {
  const { name, specifier, catalogs, root } = options;
  const ofRoot = (dependency: string) =>
    root.optionalDependencies?.[dependency] ??
    root.dependencies?.[dependency] ??
    root.devDependencies?.[dependency];
  const own = specifier.startsWith("$") ? ofRoot(specifier.slice(1)) : specifier;
  if (own === undefined || !own.startsWith(CATALOG)) {
    return Option.fromUndefinedOr(own);
  }
  return Option.fromUndefinedOr(catalogs.entries[own.slice(CATALOG.length) || "default"]?.[name]);
};
