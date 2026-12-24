import type * as PackageJson from "@camocado/clikit/repo/PackageJson";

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
