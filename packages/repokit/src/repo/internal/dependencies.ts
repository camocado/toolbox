import * as PackageJson from "@camocado/clikit/repo/PackageJson";

/**
 * The fields whose `workspace:` entries a package is built against, and its
 * consumers install: `devDependencies` reach only its tests, or a CLI's bundle.
 *
 * @internal
 */
export const BUILD_DEPENDENCY_FIELDS: ReadonlyArray<PackageJson.DependencyField> = [
  "dependencies",
  "peerDependencies",
];

/**
 * The fields `vp run -r build` orders packages by: it refuses to run when their
 * `workspace:` entries form a cycle through a package with a `build` script. It doesn't follow `optionalDependencies`.
 *
 * @internal
 */
export const BUILD_ORDER_FIELDS: ReadonlyArray<PackageJson.DependencyField> = [
  ...BUILD_DEPENDENCY_FIELDS,
  "devDependencies",
];

/**
 * Whether a specifier resolves inside the Repo.
 *
 * @internal
 */
export const isRepoSpecifier = (specifier: string) => specifier.startsWith("workspace:");

/**
 * The entries a manifest resolves inside the Repo: every one, in any field,
 * whose specifier uses the `workspace:` protocol.
 *
 * @internal
 */
export const workspaceEntries = (manifest: PackageJson.PackageJson) =>
  PackageJson.dependencies(manifest).filter(({ specifier }) => isRepoSpecifier(specifier));
