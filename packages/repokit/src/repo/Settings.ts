/**
 * The Repo's settings, in `.rk/settings.json` at its root: the scopes packages
 * are named under, and the TypeScript compiler it uses and whether through
 * effect-tsgo. Where packages and AI docs are is a convention, not a setting.
 * `rk init` writes them, `rk config` changes them, and every command but
 * `init` needs them.
 */
import * as Context from "effect/Context";
import * as Schema from "effect/Schema";

/**
 * The settings file, from the Repo's root, which it marks: the nearest folder
 * holding it is the root, whichever package manager the Repo uses. The file and
 * not its folder, so a stray `.rk/` marks nothing.
 */
export const FILE = ".rk/settings.json";

/**
 * The JSON Schema an editor checks the settings file with, from the file: the
 * one the installed repokit ships, so it matches the `rk` that reads the file.
 */
export const JSON_SCHEMA = "../node_modules/@camocado/repokit/settings.schema.json";

/**
 * An npm scope, `@` included, such as `@acme`.
 *
 * **When to use**
 *
 * Decode a scope a person typed with `Model.decodeScope`, which adds a missing
 * `@` first.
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
 */
export type Scope = typeof Scope.Type;

/**
 * The TypeScript compiler the Repo builds and checks with: `tsc`, from the
 * `typescript` package, or `tsrs`.
 */
export const TsCompiler = Schema.Literals(["tsc", "tsrs"]);
/**
 * The TypeScript compiler the Repo builds and checks with.
 */
export type TsCompiler = typeof TsCompiler.Type;

/**
 * The Repo's settings, all of them set. The descriptions are what an editor
 * shows, through the JSON Schema.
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
  /** The TypeScript compiler, which `jsdoc check` and `dts check` run. */
  tsCompiler: TsCompiler.annotate({
    description: "The TypeScript compiler the Repo builds and checks with: tsc or tsrs.",
  }),
  /** Whether `jsdoc check` runs the compiler through effect-tsgo. */
  effectTsGo: Schema.Boolean.annotate({
    description:
      "Whether rk jsdoc check runs the compiler through effect-tsgo, which adds Effect's diagnostics.",
  }),
});
/**
 * The Repo's settings, all of them set.
 */
export interface Settings extends Schema.Schema.Type<typeof Settings> {}

/**
 * The setting that holds the scope a package is named in, by its visibility.
 */
export const SCOPE_SETTING = {
  public: "publicScope",
  private: "privateScope",
} as const satisfies Record<string, keyof Settings>;

/**
 * The scope a package is named in, by its visibility.
 */
export const scopeFor = (options: {
  readonly settings: Settings;
  readonly visibility: keyof typeof SCOPE_SETTING;
}): Scope => options.settings[SCOPE_SETTING[options.visibility]];

/**
 * The settings file's contents: the settings, and the JSON Schema it names.
 * `settings.schema.json` is this as a JSON Schema, and a test keeps them alike.
 */
export const File = Schema.Struct({
  /** The JSON Schema an editor checks the file with. */
  $schema: Schema.optionalKey(Schema.String),
  ...Settings.fields,
});
/**
 * The settings file's contents.
 */
export interface File extends Schema.Schema.Type<typeof File> {}

/**
 * The settings of the Repo a command is run in. Every command but `init` is
 * given it, and fails before it starts when the Repo has none.
 */
export class Current extends Context.Service<Current, Settings>()(
  "@camocado/repokit/Settings/Current",
) {}

/**
 * One setting as it reads in the settings file, and where, for a message that
 * tells a person which to change.
 */
export const asWritten = ({
  key,
  value,
}: {
  readonly key: keyof Settings;
  readonly value?: string;
}): string =>
  `${value === undefined ? `"${key}"` : `"${key}": ${JSON.stringify(value)}`} in ${FILE}`;
