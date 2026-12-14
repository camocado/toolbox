/**
 * The errors the commands raise themselves; those about the Repo are clikit-repo's.
 */
import { Schema } from "effect";
import { CliError } from "effect/cli";

/**
 * Two flags given together that each choose the same thing.
 *
 * @internal
 */
export class ConflictingFlags extends Schema.TaggedError<
  ConflictingFlags,
  { readonly brand: unique symbol }
>()("ConflictingFlags", {
  /** The flags given together, as typed, such as `--dev`. */
  flags: Schema.Array(Schema.String),
}) {
  override get message() {
    return `${this.flags.join(" and ")} can't be given together; pass only one: --dev for a package only tests and tools use, --peer for one the consumer provides`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * `ai-doc clean` given no folder to clear.
 *
 * @internal
 */
export class NoFolderChosen extends Schema.TaggedError<
  NoFolderChosen,
  { readonly brand: unique symbol }
>()("NoFolderChosen", {
  /** The flags that each choose one folder, such as `--tmp`. */
  flags: Schema.Array(Schema.String),
}) {
  override get message() {
    return `No folder to clear: pass ${this.flags.join(", ")} or --all`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * What is in the folders `ai-doc clean` clears is no longer what it listed.
 *
 * @internal
 */
export class FoldersChanged extends Schema.TaggedError<
  FoldersChanged,
  { readonly brand: unique symbol }
>()("FoldersChanged", {}) {
  override get message() {
    return "What is in the folders changed while this ran, so nothing was deleted. Run it again to see the new list";
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}
