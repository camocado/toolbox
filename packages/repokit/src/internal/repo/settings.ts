/**
 * The Repo's settings, in `.rk/settings.json` at its root: the scopes packages
 * are named under, the Workspace patterns `rk` manages, the TypeScript compiler
 * it uses, and where the AI docs are. `rk init` writes them, `rk config` changes them, and every
 * command but `init` needs them.
 */
import { Context, PathFilter, Result, Schema } from "effect";

/**
 * The settings file, from the Repo's root.
 *
 * @internal
 */
export const FILE = ".rk/settings.json";

/**
 * The JSON Schema an editor checks the settings file with, from the file: the
 * one the installed repokit ships, so it matches the `rk` that reads the file.
 *
 * @internal
 */
export const JSON_SCHEMA = "../node_modules/@camocado/repokit/settings.schema.json";

/**
 * An npm scope, `@` included, such as `@acme`.
 *
 * **When to use**
 *
 * Decode a scope a person typed with `Model.decodeScope`, which adds a missing
 * `@` first.
 *
 * @internal
 */
export const Scope = Schema.String.pipe(
  Schema.check(
    // Only a pattern with the `u` flag reaches the JSON Schema.
    Schema.isPattern(/^@[a-z0-9][a-z0-9._~-]*$/u, {
      expected: "a lowercase npm scope such as @your-org",
    }),
  ),
  Schema.brand("Scope"),
);
/**
 * An npm scope, `@` included, such as `@acme`.
 *
 * @internal
 */
export type Scope = typeof Scope.Type;

/**
 * A tsc-compatible compiler as a command, the program then its arguments, such
 * as `["effect-tsgo", "tsrs"]`: it takes `-p <tsconfig>` and `--pretty false`,
 * and prints `file(line,col): error TS…: message`.
 *
 * **When to use**
 *
 * Decode one a person typed with `Model.decodeCompilerCommand`.
 *
 * @internal
 */
export const CompilerCommand = Schema.NonEmptyArray(Schema.NonEmptyString);
/**
 * A tsc-compatible compiler as a command, the program then its arguments, such
 * as `["effect-tsgo", "tsrs"]`.
 *
 * @internal
 */
export type CompilerCommand = typeof CompilerCommand.Type;

/**
 * The managed patterns: the Workspace patterns whose packages `rk` may change,
 * each written as the workspace file has it, such as `packages/*`.
 *
 * @internal
 */
export const Workspaces = Schema.NonEmptyArray(Schema.NonEmptyString);
/**
 * The managed patterns: the Workspace patterns whose packages `rk` may change.
 *
 * @internal
 */
export type Workspaces = typeof Workspaces.Type;

/**
 * Where the managed packages are, as a message says it: `apps/*` or `packages/*`.
 *
 * @internal
 */
export const showWorkspaces = (workspaces: Workspaces) => workspaces.join(" or ");

/** Whether `PathFilter` takes `pattern`, and it names more than the root itself, which would match nothing. */
const reachesBelowRoot = (pattern: string) =>
  pattern.split("/").some((segment) => segment !== "" && segment !== ".") &&
  Result.isSuccess(Result.try(() => PathFilter.include(pattern)));

/**
 * A pattern for folders of AI docs, from the Repo's root, such as `ai-docs/*`.
 * It covers what it matches and everything under it.
 *
 * **When to use**
 *
 * Decode those a person typed with `Model.decodeAiDocs`.
 *
 * @internal
 */
export const AiDocsPattern = Schema.String.pipe(
  Schema.check(
    // What `PathFilter` takes: it dies on a pattern that is absolute or has a `..`.
    // A leading `!` would match nothing, since each pattern only adds folders.
    Schema.isPattern(/^(?![!/])(?!(?:.*\/)?\.\.(?:\/|$)).+$/u, {
      expected: "a glob pattern from the Repo's root such as ai-docs/*",
    }),
    // The rest of what it dies on, such as a `..` in braces, which an editor can't tell.
    Schema.makeFilter(reachesBelowRoot, {
      expected: "a glob pattern from the Repo's root such as ai-docs/*",
    }),
  ),
);

/**
 * The patterns for the Repo's folders of AI docs; none when it has none.
 *
 * @internal
 */
export const AiDocs = Schema.Array(AiDocsPattern);
/**
 * The patterns for the Repo's folders of AI docs; none when it has none.
 *
 * @internal
 */
export type AiDocs = typeof AiDocs.Type;

/**
 * The Repo's settings, all of them set. The descriptions are what an editor
 * shows, through the JSON Schema.
 *
 * @internal
 */
export const Settings = Schema.Struct({
  /** The scope private packages are named under. */
  privateScope: Scope.annotate({
    description: "The npm scope private packages are named under, such as @repo.",
  }),
  /** The scope public packages publish under. */
  publicScope: Scope.annotate({
    description: "The npm scope public packages publish under, such as @your-org.",
  }),
  /** The Workspace patterns whose packages `rk` may change. */
  workspaces: Workspaces.annotate({
    description:
      "The Workspace patterns whose packages rk may change, each as pnpm-workspace.yaml has it, such as libs/*.",
  }),
  /** The TypeScript compiler, which `jsdoc typecheck` runs. */
  tsCompilerCommand: CompilerCommand.annotate({
    description:
      'The tsc-compatible TypeScript compiler and its arguments, such as ["effect-tsgo", "tsrs"].',
  }),
  /** The folders of AI docs, which `ai-doc check` scans. */
  aiDocs: AiDocs.annotate({
    description:
      "Glob patterns, from the root, for the folders of AI docs, such as ai-docs/*. Each covers what it matches and everything under it.",
  }),
});
/**
 * The Repo's settings, all of them set.
 *
 * @internal
 */
export interface Settings extends Schema.Schema.Type<typeof Settings> {}

/**
 * The settings file's contents: the settings, and the JSON Schema it names.
 * `settings.schema.json` is this as a JSON Schema, and a test keeps them alike.
 *
 * @internal
 */
export const File = Schema.Struct({
  /** The JSON Schema an editor checks the file with. */
  $schema: Schema.optionalKey(Schema.String),
  ...Settings.fields,
});
/**
 * The settings file's contents.
 *
 * @internal
 */
export interface File extends Schema.Schema.Type<typeof File> {}

/**
 * The settings of the Repo a command is run in. Every command but `init` is
 * given it, and fails before it starts when the Repo has none.
 *
 * @internal
 */
export class Current extends Context.Service<Current, Settings>()(
  "@camocado/repokit/internal/repo/Settings/Current",
) {}

/**
 * One setting as it reads in the settings file, and where, for a message that
 * tells a person which to change.
 *
 * @internal
 */
export const asWritten = (key: keyof Settings, value?: string): string =>
  `${value === undefined ? `"${key}"` : `"${key}": ${JSON.stringify(value)}`} in ${FILE}`;
