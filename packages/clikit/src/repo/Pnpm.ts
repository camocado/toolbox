/**
 * pnpm. A Repo on Vite+ can use `VitePlus.pnpm`, which runs it through `vp`.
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
import * as PackageJson from "./PackageJson.ts";
import * as PackageManager from "./PackageManager.ts";

// An empty file, and an empty field in one, are null in YAML; pnpm takes both, but no empty named catalog.
const Workspace = Schema.NullOr(
  Schema.Struct({ packages: Schema.String.pipe(Schema.Array, Schema.NullOr, Schema.optionalKey) }),
);
const Catalog = Schema.Record(Schema.String, Schema.String);
const WithCatalogs = Schema.NullOr(
  Schema.Struct({
    catalog: Catalog.pipe(Schema.NullOr, Schema.optionalKey),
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

/** The package an override's key is for: `vite`, of `vite@*` and of `other@1>vite`. */
const overridden = (key: string) =>
  // As pnpm splits it: a `>` after a space, `|` or `@` is part of a range.
  key.replace(/^.*?[^ |@]>/, "").replace(/(?!^)@.*$/, "");

const CATALOG = "catalog:";

/**
 * What the override of `key` with `specifier` comes to, as pnpm resolves it: a
 * dependency of the root's named with `$`, and then a catalog, whose entry is
 * for the package overridden even when `$` led to it.
 */
const resolved = (options: {
  readonly key: string;
  readonly specifier: string;
  readonly catalogs: PackageManager.Catalogs["entries"];
  readonly root: PackageJson.PackageJson;
}): Option.Option<string> => {
  const { key, specifier, catalogs, root } = options;
  // The order pnpm looks in: optional first, and never a peer dependency.
  const ofRoot = (name: string) =>
    root.optionalDependencies?.[name] ?? root.dependencies?.[name] ?? root.devDependencies?.[name];
  const followed = specifier.startsWith("$") ? ofRoot(specifier.slice(1)) : specifier;
  return Option.fromUndefinedOr(
    followed !== undefined && followed.startsWith(CATALOG)
      ? catalogs[followed.slice(CATALOG.length).trim() || "default"]?.[overridden(key)]
      : followed,
  );
};

const NAME = "pnpm";

const make = Effect.gen(function* () {
  const root = yield* CliKit.Root;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const commands = yield* commandsAtRoot;
  const file = path.join(root, "pnpm-workspace.yaml");
  const catalogs = readWorkspace(file, WithCatalogs).pipe(
    Effect.map((workspace) => {
      const all = { default: workspace?.catalog ?? null, ...workspace?.catalogs };
      return { file, entries: Record.filter(all, Predicate.isNotNull) };
    }),
    Effect.withSpan("Pnpm.catalogs"),
  );

  return PackageManager.PackageManager.of({
    name: NAME,
    patterns: readWorkspace(file, Workspace).pipe(
      Effect.map((workspace) => workspace?.packages ?? []),
      Effect.withSpan("Pnpm.patterns"),
    ),
    catalogs,
    overrides: Effect.gen(function* () {
      const written = (yield* readWorkspace(file, WithOverrides))?.overrides ?? {};
      const { entries } = yield* catalogs;
      const manifest = Object.values(written).some((specifier) => specifier.startsWith("$"))
        ? (yield* PackageJson.read(path.join(root, "package.json"))).manifest
        : {};
      return {
        file,
        entries: Record.getSomes(
          Record.map(written, (specifier, key) =>
            resolved({ key, specifier, catalogs: entries, root: manifest }),
          ),
        ),
      };
    }).pipe(Effect.withSpan("Pnpm.overrides")),
    packages: listedPackages(commands, ["pnpm", "ls", "-r", "--depth", "-1", "--json"]).pipe(
      Effect.withSpan("Pnpm.packages"),
    ),
    install: commands.run(["pnpm", "install"]).pipe(Effect.withSpan("Pnpm.install")),
    isInstalled: Effect.fn("Pnpm.isInstalled")((tool) =>
      fs.exists(path.join(root, "node_modules", ".bin", tool)),
    ),
    // Else pnpm installs first when a package.json changed since the last install.
    exec: Effect.fn("Pnpm.exec")((tool) =>
      commands.outputAndExitCode([
        "pnpm",
        "--config.verify-deps-before-run=false",
        "exec",
        ...tool,
      ]),
    ),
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
