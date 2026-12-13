import * as PackageJson from "@camocado/clikit-repo/PackageJson";

/**
 * The fields whose `workspace:` entries the build needs: devDependencies only
 * reach tests.
 *
 * @internal
 */
export const BUILD_DEPENDENCY_FIELDS: ReadonlyArray<PackageJson.DependencyField> = [
  "dependencies",
  "peerDependencies",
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
