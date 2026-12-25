/**
 * `doctor`, every check repokit has as one run. A new check is added here too.
 */
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Command from "effect/cli/Command";
import * as Check from "@camocado/clikit/Check";
import * as Draft from "@camocado/clikit/Draft";
import * as Output from "@camocado/clikit/Output";
import * as AiDocs from "../repo/AiDocs.ts";
import * as DisableComments from "../repo/DisableComments.ts";
import * as MarkdownLinks from "../repo/MarkdownLinks.ts";
import type * as PackageRules from "../repo/PackageRules.ts";
import * as RepoError from "../repo/RepoError.ts";
import { aiDoc } from "./AiDoc.ts";
import * as AiDocCheck from "./AiDocCheck.ts";
import { dts } from "./Dts.ts";
import * as DtsCheck from "./DtsCheck.ts";
import { jsdoc } from "./Jsdoc.ts";
import * as JsdocCheck from "./JsdocCheck.ts";
import { lint } from "./Lint.ts";
import * as LintCheck from "./LintCheck.ts";
import { md } from "./Md.ts";
import * as MdCheck from "./MdCheck.ts";
import * as Options from "./internal/options.ts";
import { pkg } from "./Pkg.ts";
import * as PkgCheck from "./PkgCheck.ts";

/** What `doctor` fixed, and what its checks read. */
export const DoctorResult = Schema.Struct({
  ...Draft.Committed.fields,
  /** What `dts check` checked. */
  declarations: DtsCheck.DtsCheckResult,
  /** What `jsdoc check` checked. */
  examples: JsdocCheck.JsdocCheckResult,
  /** What `ai-doc check` checked. */
  aiDocs: AiDocCheck.AiDocCheckResult,
  /** What `md check` checked. */
  markdown: MdCheck.MdCheckResult,
  /** What `lint check` checked. */
  sources: LintCheck.LintCheckResult,
});
/** What `doctor` fixed, and what its checks read. */
export interface DoctorResult extends Schema.Schema.Type<typeof DoctorResult> {}

/** What each check did and covered, labelled with its command group. Only `pkg check` changes files, so the Draft's lines are its own. */
const text = Effect.fnUntraced(function* (result: DoctorResult, checked: PackageRules.Checked) {
  return Check.labelled([
    {
      name: pkg.name,
      lines: yield* PkgCheck.text(result, checked),
    },
    { name: dts.name, lines: yield* DtsCheck.text(result.declarations) },
    { name: jsdoc.name, lines: yield* JsdocCheck.text(result.examples) },
    { name: aiDoc.name, lines: yield* AiDocCheck.text(result.aiDocs) },
    { name: md.name, lines: yield* MdCheck.text(result.markdown) },
    { name: lint.name, lines: yield* LintCheck.text(result.sources) },
  ]);
});

/** The `doctor` command. */
export const doctor = Command.make("doctor", { fix: Check.flag }, () =>
  Effect.gen(function* () {
    const draft = yield* Draft.Draft;
    const checked = yield* PkgCheck.checkPackages.pipe(Check.named(pkg.name));
    const declarations = yield* DtsCheck.checkDeclarations().pipe(Check.named(dts.name));
    const examples = yield* JsdocCheck.checkExamples().pipe(Check.named(jsdoc.name));
    const aiDocs = yield* AiDocs.check().pipe(Check.named(aiDoc.name));
    const markdown = yield* MarkdownLinks.check().pipe(Check.named(md.name));
    const sources = yield* DisableComments.check().pipe(Check.named(lint.name));
    // Last, so a check that can't run leaves nothing written.
    const committed = yield* draft.commit;
    return { ...committed, declarations, examples, aiDocs, markdown, sources, checked };
  }).pipe(
    RepoError.fromPlatformError,
    Check.failOnFindings,
    // `checked` is for the text alone: the Result is what `--json` prints.
    Effect.flatMap(({ checked, ...result }) =>
      Effect.succeed(DoctorResult.make(result)).pipe(
        Output.command({ result: DoctorResult, text: (result) => text(result, checked) }),
      ),
    ),
  ),
).pipe(
  Check.provide,
  Command.withDescription(
    "Run every check on the Repo, and list everything they find under the command group whose check finds it. --fix writes what can be derived; the rest needs a decision",
  ),
  Options.examples([
    { args: "", description: "List what is out of place, and change nothing (CI)" },
    { args: "--fix", description: "Fix what can be derived, and list what needs a decision" },
  ]),
);
