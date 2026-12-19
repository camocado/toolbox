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
import * as Fragments from "./fragments.ts";

/** What every new package is developed with. */
const devDependencies = {
  [Fragments.runtime.platform]: "catalog:effect",
  "@effect/vitest": "catalog:effect",
  [Fragments.runtime.types.package]: "catalog:tooling",
  effect: "catalog:effect",
};

const manifests = {
  library: {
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
  },
} satisfies Record<Model.NewKind, OmitIndexSignature<PackageJson>>;

/**
 * The `package.json` of a new private package. Making it public is
 * `Plan.makePublic`'s step.
 *
 * @internal
 */
export const manifest = (options: { readonly name: string; readonly kind: Model.NewKind }) => ({
  name: options.name,
  version: "0.0.0",
  private: true,
  type: "module" as const,
  ...manifests[options.kind],
});

/**
 * The `tsconfig.json` of a new package, extending the Repo's shared rules at
 * `base`, relative to the package and with `/`.
 *
 * @internal
 */
export const tsConfig = (base: string) =>
  ({
    $schema: "https://json.schemastore.org/tsconfig",
    extends: base,
    include: ["src/**/*.ts", "test/**/*.ts", "test/**/*.json"],
    compilerOptions: { types: [Fragments.runtime.types.ambient] },
  }) satisfies TsConfigJson & { readonly $schema: string };
