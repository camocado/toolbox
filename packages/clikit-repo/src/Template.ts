/**
 * What `Repo.template` reads from the templates the CLI ships, and `Plan.create`
 * makes a new package from.
 *
 * @since 1.0.0
 */

/**
 * A template as `pkg add` copies it.
 *
 * @category models
 * @since 1.0.0
 */
export interface Template {
  /** The template's directory name, as `--template` takes it. */
  readonly name: string;
  /** Absolute: templates ship inside the CLI, wherever it runs from. */
  readonly dir: string;
  /** Each `.ts` and `.json` file's text, keyed by its path inside the template. */
  readonly files: ReadonlyMap<string, string>;
  /** Directories inside the template that the copy must not keep. */
  readonly pruned: ReadonlyArray<string>;
}
