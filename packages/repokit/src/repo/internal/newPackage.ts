/**
 * What a new package starts with beside its Starter: its `package.json` and
 * `tsconfig.json`, by its kind, and its README. Each is written once, and is
 * then the package's own.
 *
 * Neither holds what `pkg check` keeps a package to, such as a blocked
 * `./internal/*` or a public package's build: its rules write that, so there is
 * one copy of each.
 */
import type * as TypeFest from "type-fest";
import * as PackageJson from "@camocado/clikit/repo/PackageJson";
import type * as Model from "../Model.ts";
import * as CliBuild from "./cliBuild.ts";
import * as Fragments from "./fragments.ts";
import * as PublishFields from "./publishFields.ts";

/** What every new package is developed with. */
const devDependencies = {
  [Fragments.runtime.platform]: "catalog:effect",
  "@effect/vitest": "catalog:effect",
  [Fragments.runtime.types.package]: "catalog:tooling",
  effect: "catalog:effect",
};

/** What `manifest` writes a new package's from. */
interface ManifestOptions {
  /** Its name, scope included. */
  readonly name: string;
  readonly kind: Model.NewKind;
  /** The specifier a CLI lists CliKit at. */
  readonly clikit: string;
}

/** What a kind's config has beside what every new package's has. */
interface KindConfig {
  readonly manifest: (
    options: ManifestOptions,
  ) => TypeFest.OmitIndexSignature<TypeFest.PackageJson>;
  /** What its `tsconfig.json` covers beside `src/` and `test/`. */
  readonly include: ReadonlyArray<string>;
}

const kinds = {
  library: {
    manifest: () => ({
      exports: {
        ...PublishFields.MANIFEST_EXPORT,
        ".": "./src/index.ts",
        "./*": "./src/*.ts",
        "./index": null,
        "./*/index": null,
      },
      // A peer, so a consumer has one copy of it.
      peerDependencies: { effect: "catalog:peers" },
      devDependencies,
    }),
    include: [],
  },
  cli: {
    // Everything in devDependencies, private or public, so it is ready to bundle.
    manifest: ({ name, clikit }) => ({
      bin: { [PackageJson.splitName(name).unscoped]: `./${CliBuild.ENTRY}` },
      exports: PublishFields.MANIFEST_EXPORT,
      devDependencies: { [CliBuild.CLIKIT]: clikit, ...devDependencies },
    }),
    // The Vite config it has once it is public.
    include: ["vite.config.ts"],
  },
} satisfies Record<Model.NewKind, KindConfig>;

/**
 * The `package.json` of a new private package. Making it public is
 * `Plan.makePublic`'s step.
 *
 * @internal
 */
export const manifest = (options: ManifestOptions) => ({
  name: options.name,
  version: "0.0.0",
  private: true,
  type: "module" as const,
  ...kinds[options.kind].manifest(options),
});

/**
 * The `tsconfig.json` of a new package, extending the Repo's shared rules at
 * `base`, relative to the package and with `/`.
 *
 * @internal
 */
export const tsConfig = (options: { readonly base: string; readonly kind: Model.NewKind }) =>
  ({
    $schema: "https://json.schemastore.org/tsconfig",
    extends: options.base,
    include: ["src/**/*.ts", "test/**/*.ts", "test/**/*.json", ...kinds[options.kind].include],
    compilerOptions: { types: [Fragments.runtime.types.ambient] },
  }) satisfies TypeFest.TsConfigJson & { readonly $schema: string };

/**
 * The README of the new package `name`: its heading, and a hint to its author
 * that no page shows. What it says from then on is the author's.
 *
 * @internal
 */
export const readme = (name: string) =>
  `# ${name}\n\n<!-- Say what the package does, who it is for, and how to use it, with an example. -->\n`;
