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
 * name it is listed by: those of `byName` in `BUILD_DEPENDENCY_FIELDS`, whatever
 * their specifier.
 *
 * @internal
 */
export const builtAgainst = (options: {
  readonly manifest: PackageJson.PackageJson;
  /** The packages to look in; one with no name is never found. */
  readonly byName: ReadonlyMap<string | undefined, Members.Member>;
}) =>
  PackageJson.dependencies(options.manifest, BUILD_DEPENDENCY_FIELDS).flatMap(({ name }) => {
    const dependency = options.byName.get(name);
    return dependency === undefined ? [] : [{ name, dependency }];
  });
