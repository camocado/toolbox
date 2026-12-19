/**
 * The config a new package starts with, by its kind: its `package.json` and
 * `tsconfig.json`. Each is written once, and is then the package's own.
 *
 * Neither holds what `pkg check` keeps a package to, such as a blocked
 * `./internal/*` or a public package's build: its rules write that, so there is
 * one copy of each.
 */
import type { OmitIndexSignature, PackageJson, TsConfigJson } from "type-fest";
import type * as Model from "./model.ts";
import * as CliBuild from "./cli-build.ts";
import * as Fragments from "./fragments.ts";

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
  /** Its name without the scope, which a CLI runs as. */
  readonly command: string;
  /** The specifier a CLI lists CliKit at. */
  readonly clikit: string;
}

const manifests = {
  library: () => ({
    exports: {
      "./package.json": "./package.json",
      ".": "./src/index.ts",
      "./*": "./src/*.ts",
      "./index": null,
      "./*/index": null,
    },
    // A peer, so a consumer has one copy of it.
    peerDependencies: { effect: "catalog:peers" },
    devDependencies,
  }),
  // Everything in devDependencies, private or public, so it is ready to bundle.
  cli: ({ command, clikit }) => ({
    bin: { [command]: "./src/bin.ts" },
    exports: CliBuild.MANIFEST_ONLY,
    devDependencies: { [CliBuild.CLIKIT]: clikit, ...devDependencies },
  }),
} satisfies Record<Model.NewKind, (options: ManifestOptions) => OmitIndexSignature<PackageJson>>;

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
  ...manifests[options.kind](options),
});

/**
 * The `tsconfig.json` of a new package, extending the Repo's shared rules at
 * `base`, relative to the package and with `/`. A CLI's covers the Vite config it
 * has once it is public.
 *
 * @internal
 */
export const tsConfig = (options: { readonly base: string; readonly kind: Model.NewKind }) =>
  ({
    $schema: "https://json.schemastore.org/tsconfig",
    extends: options.base,
    include: [
      "src/**/*.ts",
      "test/**/*.ts",
      "test/**/*.json",
      ...(options.kind === "cli" ? ["vite.config.ts"] : []),
    ],
    compilerOptions: { types: [Fragments.runtime.types.ambient] },
  }) satisfies TsConfigJson & { readonly $schema: string };
