/**
 * Working in a Repo: primitives any CLI can use, whatever its conventions.
 * Imported from `@camocado/clikit/repo`, and left out of the root, so a CLI
 * that never imports it bundles none of it. Each module is also importable on
 * its own, as `@camocado/clikit/repo/<Module>`.
 *
 * @since 1.0.0
 */

/**
 * How the packages of a Repo depend on each other, as Effect's `Graph`, with the
 * paths and cycles among them.
 *
 * @since 1.0.0
 */
export * as DependencyGraph from "./DependencyGraph.ts";

/**
 * The formatter a Repo uses, of those the CLI supports.
 *
 * @since 1.0.0
 */
export * as Formatter from "./Formatter.ts";

/**
 * Which of a Repo's files git keeps.
 *
 * @since 1.0.0
 */
export * as Git from "./Git.ts";

/**
 * Reading and editing `package.json` through the Draft, and what npm and Node
 * take from its fields.
 *
 * @since 1.0.0
 */
export * as PackageJson from "./PackageJson.ts";

/**
 * Which files npm packs from a package, from its manifest.
 *
 * @since 1.0.0
 */
export * as Packlist from "./Packlist.ts";

/**
 * The package manager a Repo uses: what it lists, installing, and running a
 * tool.
 *
 * @since 1.0.0
 */
export * as PackageManager from "./PackageManager.ts";

/**
 * pnpm, and what an override of its comes to.
 *
 * @since 1.0.0
 */
export * as Pnpm from "./Pnpm.ts";

/**
 * The Repo a CLI is working in: its root and its packages.
 *
 * @since 1.0.0
 */
export * as Repo from "./Repo.ts";

/**
 * Reading a folder of files the CLI provides, to write into the Repo.
 *
 * @since 1.0.0
 */
export * as Template from "./Template.ts";

/**
 * Finding the tools a Repo uses from the Repo itself: its `PackageManager` and
 * its `Formatter`.
 *
 * @since 1.0.0
 */
export * as Toolchain from "./Toolchain.ts";

/**
 * Reading and editing a `tsconfig.json` through the Draft, comments kept.
 *
 * @since 1.0.0
 */
export * as TsConfig from "./TsConfig.ts";

/**
 * Vite+: its formatter, pnpm run through it, and what it orders a build by.
 *
 * @since 1.0.0
 */
export * as VitePlus from "./VitePlus.ts";

/**
 * What a Workspace pattern excludes, which folders it matches, and where a new
 * package can go.
 *
 * @since 1.0.0
 */
export * as WorkspacePattern from "./WorkspacePattern.ts";
