import * as PackageJson from "@camocado/clikit/repo/PackageJson";
import type * as Members from "../Members.ts";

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
 * The packages of the Repo a manifest's package is built against, each with the
 * name and the field it is listed by: its Repo dependencies in
 * `BUILD_DEPENDENCY_FIELDS` that `byName` has. A version from npm, even of a
 * name in the Repo, is no package of the Repo's.
 *
 * @internal
 */
export const builtAgainst = (options: {
  readonly manifest: PackageJson.PackageJson;
  /** The packages to look in; one with no name is never found. */
  readonly byName: ReadonlyMap<string | undefined, Members.Member>;
}) =>
  PackageJson.dependencies(options.manifest, BUILD_DEPENDENCY_FIELDS)
    .filter(PackageJson.isRepoDependency)
    .flatMap(({ name, field }) => {
      const dependency = options.byName.get(name);
      return dependency === undefined ? [] : [{ name, field, dependency }];
    });

/**
 * Whether `specifier` leads to a folder or a tarball on the disk, as `link:../core`
 * does: not a Repo dependency, but not from npm either.
 *
 * @internal
 */
export const isOnDisk = (specifier: string) => /^(link|file):/.test(specifier);
