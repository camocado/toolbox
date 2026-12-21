/**
 * The errors the commands raise themselves; those about the Repo are CliKit's, from `@camocado/clikit/repo`.
 */
import * as Schema from "effect/Schema";
import * as CliError from "effect/cli/CliError";

const TypeId = "~@camocado/repokit/Errors";

/**
 * Two flags given together that each choose the same thing.
 *
 * @internal
 */
export class ConflictingFlags extends Schema.TaggedError<ConflictingFlags>(
  `${TypeId}/ConflictingFlags`,
)("ConflictingFlags", {
  /** The flags given together, as typed, such as `--dev`. */
  flags: Schema.Array(Schema.String),
}) {
  readonly [TypeId] = TypeId;

  override get message() {
    return `${this.flags.join(" and ")} can't be given together; pass only one: --dev for a package only tests and tools use, --peer for one the consumer provides`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * `pkg add --link` given for a Library, which has no command to run by name.
 *
 * @internal
 */
export class LinkWithoutCli extends Schema.TaggedError<LinkWithoutCli>(`${TypeId}/LinkWithoutCli`)(
  "LinkWithoutCli",
  {},
) {
  readonly [TypeId] = TypeId;

  override get message() {
    return "--link is only for a CLI, which it lets you run by name; leave it out for a library";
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
export class NoFolderChosen extends Schema.TaggedError<NoFolderChosen>(`${TypeId}/NoFolderChosen`)(
  "NoFolderChosen",
  {
    /** The flags that each choose one folder, such as `--tmp`. */
    flags: Schema.Array(Schema.String),
  },
) {
  readonly [TypeId] = TypeId;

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
export class FoldersChanged extends Schema.TaggedError<FoldersChanged>(`${TypeId}/FoldersChanged`)(
  "FoldersChanged",
  {},
) {
  readonly [TypeId] = TypeId;

  override get message() {
    return "What is in the folders changed while this ran, so nothing was deleted. Run it again to see the new list";
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}
