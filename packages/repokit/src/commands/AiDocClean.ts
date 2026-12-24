/**
 * `ai-doc clean`, which empties the inbox, outbox and temp folders.
 */
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Option from "effect/Option";
import * as Record from "effect/Record";
import * as Schema from "effect/Schema";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as Ask from "@camocado/clikit/Ask";
import * as Change from "@camocado/clikit/Change";
import * as Confirmation from "@camocado/clikit/Confirmation";
import * as Draft from "@camocado/clikit/Draft";
import * as DryRun from "@camocado/clikit/DryRun";
import * as Output from "@camocado/clikit/Output";
import * as Clean from "../repo/Clean.ts";
import * as Folders from "../repo/Folders.ts";
import * as Repo from "../repo/Repo.ts";
import * as RepoError from "../repo/RepoError.ts";
import * as Errors from "./Errors.ts";
import * as Options from "./internal/options.ts";
import * as PlanOutput from "./internal/planOutput.ts";

/** What `ai-doc clean` did. */
export const CleanResult = Schema.Union([
  /** What was deleted: nothing, when the folders held nothing. */
  Schema.TaggedStruct("Cleaned", { ...Draft.Committed.fields, ...Clean.Contents.fields }),
  /** Declined at the confirmation prompt: nothing was deleted. */
  Schema.TaggedStruct("Aborted", {}),
]).pipe(Schema.toTaggedUnion("_tag"));
/** What `ai-doc clean` did. */
export type CleanResult = typeof CleanResult.Type;

const isNothing = ({ files, emptyFolders }: Clean.Contents) =>
  files.length === 0 && emptyFolders.length === 0;

const text = CleanResult.match({
  Aborted: () => PlanOutput.nothingDeleted,
  Cleaned: (result) =>
    isNothing(result)
      ? Effect.map(PlanOutput.show, (show) => [
          `${show.tag("unchanged", "info")} nothing to delete`,
        ])
      : // Every file, where the Draft's own changes name only the subfolder it was in.
        Draft.outputText({
          ...result,
          changes: [...result.files, ...result.emptyFolders].map((path) =>
            Change.Change.cases.Remove.make({ path }),
          ),
        }),
});

/** All that will go, as text above the question. */
const listing = (show: PlanOutput.Show, { files, emptyFolders }: Clean.Contents) =>
  [
    "These files will be deleted. Git may not track them, so you may not be able to bring them back:",
    ...files.map((file) => `  ${show.path(file)}`),
    ...emptyFolders.map((folder) => `  ${show.path(folder)}/`),
  ].join("\n");

/** How much will go, such as `3 files` or `1 file and 2 empty folders`. */
const amount = ({ files, emptyFolders }: Clean.Contents) =>
  [
    { count: files.length, noun: "file" },
    { count: emptyFolders.length, noun: "empty folder" },
  ]
    .filter(({ count }) => count > 0)
    .map(({ count, noun }) => `${count} ${noun}${count === 1 ? "" : "s"}`)
    .join(" and ");

/** Whether to clear each folder. Optional, so `--all --no-tmp` can leave one out. */
const folderFlags = Record.map(Folders.EMPTIED, (folder, name) =>
  Flag.Boolean(name).pipe(Flag.withDescription(`Clear every ${folder}/`), Flag.optional),
);

/** The `ai-doc clean` command. */
export const clean = Command.make(
  "clean",
  {
    ...folderFlags,
    all: Flag.Boolean("all").pipe(
      Flag.withDescription("Clear all three (`--all --no-inbox` leaves one out)"),
      Flag.withDefault(false),
    ),
    autoConfirm: Confirmation.flag,
    dryRun: DryRun.flag,
  },
  (options) =>
    Effect.gen(function* () {
      const names = Record.keys(Folders.EMPTIED);
      const folders = names
        .filter((name) => Option.getOrElse(options[name], () => options.all))
        .map((name) => Folders.EMPTIED[name]);
      if (folders.length === 0) {
        return yield* Errors.NoFolderChosen.make({ flags: names.map((name) => `--${name}`) });
      }
      const repo = yield* Repo.Repo;
      const draft = yield* Draft.Draft;
      const contents = yield* repo.planClean({ folders });
      const show = yield* PlanOutput.show;
      const confirmed =
        isNothing(contents) ||
        (yield* Confirmation.confirm({
          question: Ask.ConfirmTyped,
          provided: options.autoConfirm,
          textBefore: listing(show, contents),
          message: `Delete ${amount(contents)}?`,
        }));
      if (!confirmed) {
        return CleanResult.cases.Aborted.make({});
      }
      // A subfolder goes whole, so a file added to it since would go without being listed.
      const now = yield* repo.planClean({ folders });
      if (!Equal.equals(now, contents)) {
        return yield* Errors.FoldersChanged.make();
      }
      return CleanResult.cases.Cleaned.make({ ...(yield* draft.commit), ...contents });
    }).pipe(RepoError.draftFailed, Output.command({ result: CleanResult, text })),
).pipe(
  DryRun.provide,
  Command.withDescription(
    "Delete what is in the inbox, outbox and temp folders of ai-docs/ and of each area, work/<area>/; each folder stays, with its .gitkeep",
  ),
  Options.examples([
    { args: "--all --dry-run", description: "List every file that would go, and delete nothing" },
    { args: "--tmp", description: "List what is in each _tmp/, then delete it once you type yes" },
    {
      args: "--inbox --outbox --auto-confirm",
      description: "Delete without the confirmation prompt",
    },
  ]),
);
