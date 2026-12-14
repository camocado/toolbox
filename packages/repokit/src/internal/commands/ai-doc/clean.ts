import { Console, Effect, Equal, Option, Schema } from "effect";
import { Command, Flag } from "effect/cli";
import * as Ask from "@camocado/clikit/Ask";
import type * as Change from "@camocado/clikit/Change";
import * as Confirmation from "@camocado/clikit/Confirmation";
import * as Draft from "@camocado/clikit/Draft";
import * as DryRun from "@camocado/clikit/DryRun";
import * as Output from "@camocado/clikit/Output";
import * as Clean from "../../repo/clean.ts";
import * as Repo from "../../repo/repo.ts";
import * as RepoError from "../../repo/repo-error.ts";
import { FoldersChanged, NoFolderChosen } from "../errors.ts";
import * as Options from "../options.ts";
import * as PlanOutput from "../plan-output.ts";

/** @internal */
export const CleanResult = Schema.Union([
  /** What was deleted: nothing, when the folders held nothing. */
  Schema.TaggedStruct("Cleaned", { ...Draft.Committed.fields, ...Clean.Contents.fields }),
  /** Declined at the confirmation prompt: nothing was deleted. */
  Schema.TaggedStruct("Aborted", {}),
]).pipe(Schema.toTaggedUnion("_tag"));
/** @internal */
export type CleanResult = typeof CleanResult.Type;

const isNothing = ({ files, emptyFolders }: Clean.Contents) =>
  files.length === 0 && emptyFolders.length === 0;

const text = CleanResult.match({
  Aborted: () =>
    Effect.map(PlanOutput.show, (show) => [`${show.tag("aborted", "caution")} nothing deleted`]),
  Cleaned: (result) =>
    isNothing(result)
      ? Effect.map(PlanOutput.show, (show) => [
          `${show.tag("unchanged", "info")} nothing to delete`,
        ])
      : // Every file, where the Draft's own changes name only the subfolder it was in.
        Draft.outputText({
          ...result,
          changes: [...result.files, ...result.emptyFolders].map((path): Change.Change => ({
            _tag: "Remove",
            path,
          })),
        }),
});

/** Lists on stderr all that will go, ahead of the question. */
const listing = Effect.fnUntraced(function* ({ files, emptyFolders }: Clean.Contents) {
  const show = yield* PlanOutput.show;
  yield* Console.error(
    [
      "These files will be deleted. Git may not track them, so you may not be able to bring them back:",
      ...files.map((file) => `  ${show.path(file)}`),
      ...emptyFolders.map((folder) => `  ${show.path(folder)}/`),
    ].join("\n"),
  );
});

/** How much will go, such as `3 files` or `1 file and 2 empty folders`. */
const amount = ({ files, emptyFolders }: Clean.Contents) =>
  [
    { count: files.length, noun: "file" },
    { count: emptyFolders.length, noun: "empty folder" },
  ]
    .filter(({ count }) => count > 0)
    .map(({ count, noun }) => `${count} ${noun}${count === 1 ? "" : "s"}`)
    .join(" and ");

/** Whether to clear one folder. Optional, so `--all --no-tmp` can leave one out. */
const folderFlag = (options: { readonly name: string; readonly folder: Clean.Folder }) =>
  Flag.Boolean(options.name).pipe(
    Flag.withDescription(`Clear every ${options.folder}/`),
    Flag.optional,
  );

/** @internal */
export const clean = Command.make(
  "clean",
  {
    inbox: folderFlag({ name: "inbox", folder: "_inbox" }),
    outbox: folderFlag({ name: "outbox", folder: "_outbox" }),
    tmp: folderFlag({ name: "tmp", folder: "_tmp" }),
    all: Flag.Boolean("all").pipe(
      Flag.withDescription("Clear all three (`--all --no-inbox` leaves one out)"),
      Flag.withDefault(false),
    ),
    autoConfirm: Confirmation.flag,
    dryRun: DryRun.flag,
  },
  (options) =>
    Effect.gen(function* () {
      const ifChosen = (
        flag: Option.Option<boolean>,
        folder: Clean.Folder,
      ): ReadonlyArray<Clean.Folder> => (Option.getOrElse(flag, () => options.all) ? [folder] : []);
      const folders = [
        ...ifChosen(options.inbox, "_inbox"),
        ...ifChosen(options.outbox, "_outbox"),
        ...ifChosen(options.tmp, "_tmp"),
      ];
      if (folders.length === 0) {
        return yield* new NoFolderChosen();
      }
      const repo = yield* Repo.Repo;
      const draft = yield* Draft.Draft;
      const contents = yield* repo.planClean({ folders });
      const confirmed =
        isNothing(contents) ||
        (yield* Confirmation.confirm({
          question: Ask.ConfirmTyped,
          provided: options.autoConfirm,
          intro: listing(contents),
          message: `Delete ${amount(contents)}? Type yes to confirm:`,
        }));
      if (!confirmed) {
        return CleanResult.cases.Aborted.make({});
      }
      // A subfolder goes whole, so a file added to it since would go without being listed.
      if (!Equal.equals(yield* repo.planClean({ folders }), contents)) {
        return yield* new FoldersChanged();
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
