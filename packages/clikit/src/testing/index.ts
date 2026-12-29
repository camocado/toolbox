/**
 * Test support for CLIs built on CliKit, as `effect/testing` is for Effect:
 * imported from `@camocado/clikit/testing`, and left out of the root.
 *
 * @since 1.0.0
 */

/**
 * A Draft whose files are held in memory, for testing code that changes files
 * through the Draft without a disk.
 *
 * @since 1.0.0
 */
export * as TestDraft from "./TestDraft.ts";

/**
 * Files and directories held in memory behind Effect's `FileSystem`, for
 * testing code that reads the disk without a temporary folder.
 *
 * @since 1.0.0
 */
export * as TestFileSystem from "./TestFileSystem.ts";

/**
 * A `Git` that reads the `.gitignore` files of a Repo in memory, for testing
 * code that asks which files git keeps without a git repository.
 *
 * @since 1.0.0
 */
export * as TestGit from "./TestGit.ts";

/**
 * A `PackageManager` and a `Formatter` that spawn no process, for testing code
 * that installs, formats, runs a tool or lists a Repo's packages.
 *
 * @since 1.0.0
 */
export * as TestToolchain from "./TestToolchain.ts";

/**
 * Runs a CLI in-process, as its entry point does, on a terminal a test
 * scripts, and gives back its exit code and what it showed.
 *
 * @since 1.0.0
 */
export * as TestCli from "./TestCli.ts";

/**
 * Keeps a Repo made for a test on a pnpm that is installed already, so running
 * the real one there looks nothing up online.
 *
 * @since 1.0.0
 */
export * as TestPnpm from "./TestPnpm.ts";
