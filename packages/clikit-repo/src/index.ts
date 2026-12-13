/**
 * CliKit's extension for working in a Repo, a pnpm monorepo: its packages,
 * their manifests and settings, how they depend on each other, its tools, and
 * the planners that change it through CliKit's Draft. Each module is also
 * importable on its own, as `@camocado/clikit-repo/<Module>`.
 *
 * @since 1.0.0
 */

/**
 * Reading and writing `package.json`.
 *
 * @since 1.0.0
 */
export * as Manifest from "./Manifest.ts";

/**
 * The Repo's packages as this run has left them, read through the Draft.
 *
 * @since 1.0.0
 */
export * as Members from "./Members.ts";

/**
 * The names a person gives a command, and decoding them from what was typed.
 *
 * @since 1.0.0
 */
export * as Model from "./Model.ts";

/**
 * The planners: each holds one package operation in the Draft.
 *
 * @since 1.0.0
 */
export * as Plan from "./Plan.ts";

/**
 * The Repo a CLI is working in: the planners with the tools that follow them,
 * the templates, and the check on examples in doc comments.
 *
 * @since 1.0.0
 */
export * as Repo from "./Repo.ts";

/**
 * The errors working in a Repo raises.
 *
 * @since 1.0.0
 */
export * as RepoError from "./RepoError.ts";

/**
 * The Repo's settings, in its root manifest.
 *
 * @since 1.0.0
 */
export * as Settings from "./Settings.ts";

/**
 * A template a new package is made from.
 *
 * @since 1.0.0
 */
export * as Template from "./Template.ts";

/**
 * The Repo's own tools: pnpm, Vite+ and its compiler.
 *
 * @since 1.0.0
 */
export * as Toolchain from "./Toolchain.ts";
