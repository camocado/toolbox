/**
 * The rules of `lint check`: a comment that turns lint rules off names each
 * one, and never `camocado/disable-reasons`, which asks each such comment for
 * its reason. Lint can't hold either itself: the comment silences the report.
 */
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Draft from "@camocado/clikit/Draft";
import * as Findings from "@camocado/clikit/Findings";
import * as KeptFiles from "./internal/keptFiles.ts";
import type { CommentsIn } from "./internal/sourceComments.ts";

/**
 * What `check` covered.
 */
export interface Checked {
  /** How many source files it read. */
  readonly checked: number;
}

/** The files oxlint reads whole. The others it lints hold scripts among markup. */
const SOURCE = /\.[cm]?[jt]sx?$/;

/** A comment that turns rules off, as oxlint reads one: which kind, then what it names. */
const DISABLE = /^((?:oxlint|eslint)-disable(?:-line|-next-line)?)(?:\s+(.*))?$/s;

const DISABLE_REASONS = "camocado/disable-reasons";

/** What starts a comment's reason, as oxlint reads it: `--` anywhere, or a dash on its own. */
const REASON = /--|(?:^|\s)-(?=\s|$)/;

/** The rules a comment turns off, from what follows its kind: those before the reason, split at commas and spaces. */
const rulesIn = (rest: string) =>
  (rest.split(REASON)[0] ?? "").split(/[\s,]+/).filter((rule) => rule !== "");

/** What is wrong with a comment, by its text; none for one that names its rules, or turns none off. */
const problemOf = (text: string): ReadonlyArray<Pick<Findings.Reported, "problem" | "fix">> => {
  const [, kind, rest = ""] = DISABLE.exec(text) ?? [];
  if (kind === undefined) return [];
  const rules = rulesIn(rest);
  if (rules.length === 0) {
    return [
      {
        problem: `${kind} names no rule, so it turns off every one`,
        fix: Findings.manual(
          `name each rule it is for, and say why after --: ${kind} <rule> -- <reason>`,
        ),
      },
    ];
  }
  return rules.includes(DISABLE_REASONS)
    ? [
        {
          problem: `${kind} turns off ${DISABLE_REASONS}, which asks each such comment for its reason`,
          fix: Findings.manual(
            `remove ${DISABLE_REASONS} from it, and say why after -- in each comment that turns a rule off`,
          ),
        },
      ]
    : [];
};

/**
 * Checks every comment that turns lint rules off in the Repo's source files,
 * less those in its skill folders, and reports what is wrong to `Findings`. With
 * no parser to read them, reports that instead, and checks nothing.
 */
export const check = Effect.fn("DisableComments.check")(function* <E, R>(options: {
  /** The Repo's root, absolute. */
  readonly root: string;
  /** Every file in the Repo git doesn't ignore, from the root. */
  readonly keptFiles: Effect.Effect<ReadonlyArray<string>, E, R>;
  /** Reads a source file's comments; none when the Repo hasn't installed the parser. */
  readonly commentsIn: Effect.Effect<Option.Option<CommentsIn>>;
}) {
  const { root } = options;
  const draft = yield* Draft.Draft;
  const findings = yield* Findings.Findings;
  const path = yield* Path.Path;
  const files = (yield* KeptFiles.present(options)).filter(
    (file) => SOURCE.test(file) && !KeptFiles.isInSkills(file),
  );
  // Before the parser is loaded, which only a Repo with source needs installed.
  if (files.length === 0) {
    return { checked: 0 } satisfies Checked;
  }
  const commentsIn = yield* options.commentsIn;
  if (Option.isNone(commentsIn)) {
    yield* findings.report({
      location: path.join(root, "package.json"),
      problem: "vite-plus, whose parser reads the source files, isn't installed, or is too old",
      fix: Findings.manual(
        "add the latest vite-plus to the root's devDependencies and run vp install",
      ),
    });
    return { checked: 0 } satisfies Checked;
  }
  const found = yield* Effect.forEach(
    files,
    Effect.fnUntraced(function* (file) {
      const location = path.join(root, file);
      const code = yield* draft.readFileString(location);
      return (yield* commentsIn.value({ file, code })).flatMap(({ text, line, column }) =>
        problemOf(text).map((one) => ({ ...one, location: `${location}:${line}:${column}` })),
      );
    }),
    { concurrency: 16 },
  );
  yield* Effect.forEach(found.flat(), findings.report, { concurrency: 1, discard: true });
  return { checked: files.length } satisfies Checked;
});
