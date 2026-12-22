/**
 * `doctor`, every check repokit has as one run. A new check is added here too.
 */
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Command from "effect/cli/Command";
import * as Check from "@camocado/clikit/Check";
import * as Draft from "@camocado/clikit/Draft";
import * as Output from "@camocado/clikit/Output";
import type * as Plan from "../repo/Plan.ts";
import * as Repo from "../repo/Repo.ts";
import * as RepoError from "../repo/RepoError.ts";
import * as ToolboxSkill from "../repo/ToolboxSkill.ts";
import { aiDoc } from "./AiDoc.ts";
import * as AiDocCheck from "./AiDocCheck.ts";
import { jsdoc } from "./Jsdoc.ts";
import * as JsdocCheck from "./JsdocCheck.ts";
import { md } from "./Md.ts";
import * as MdCheck from "./MdCheck.ts";
import * as Options from "./internal/options.ts";
import { pkg } from "./Pkg.ts";
import * as PkgCheck from "./PkgCheck.ts";
import { skill } from "./Skill.ts";
import * as SkillCheck from "./SkillCheck.ts";

/** What `doctor` fixed, and what its checks read. */
export const DoctorResult = Schema.Struct({
  ...Draft.Committed.fields,
  /** What `jsdoc check` checked. */
  examples: JsdocCheck.JsdocCheckResult,
  /** What `ai-doc check` checked. */
  aiDocs: AiDocCheck.AiDocCheckResult,
  /** What `md check` checked. */
  markdown: MdCheck.MdCheckResult,
});
/** What `doctor` fixed, and what its checks read. */
export interface DoctorResult extends Schema.Schema.Type<typeof DoctorResult> {}

/**
 * What each check did and covered, labelled with its command group. `skill
 * check` changes the toolbox skill alone, so every other change is `pkg check`'s.
 */
const text = Effect.fnUntraced(function* (result: DoctorResult, checked: Plan.Checked) {
  const { root } = yield* Repo.Repo;
  const skillFile = yield* ToolboxSkill.pathIn(root);
  const skillChanges = result.changes.filter(({ path }) => path === skillFile);
  const pkgChanges = result.changes.filter(({ path }) => path !== skillFile);
  return Check.labelled([
    {
      name: pkg.name,
      lines: yield* PkgCheck.text({ ...result, changes: pkgChanges }, checked),
    },
    { name: jsdoc.name, lines: yield* JsdocCheck.text(result.examples) },
    { name: aiDoc.name, lines: yield* AiDocCheck.text(result.aiDocs) },
    { name: md.name, lines: yield* MdCheck.text(result.markdown) },
    { name: skill.name, lines: yield* SkillCheck.text({ ...result, changes: skillChanges }) },
  ]);
});

/** The `doctor` command. */
export const doctor = Command.make("doctor", { fix: Check.flag }, () =>
  Effect.gen(function* () {
    const repo = yield* Repo.Repo;
    const draft = yield* Draft.Draft;
    const checked = yield* repo.check.pipe(Check.named(pkg.name));
    const examples = yield* JsdocCheck.checkExamples().pipe(Check.named(jsdoc.name));
    const aiDocs = yield* repo.checkAiDocs.pipe(Check.named(aiDoc.name));
    const markdown = yield* repo.checkMarkdown.pipe(Check.named(md.name));
    yield* repo.checkSkill.pipe(Check.named(skill.name));
    // Last, so a check that can't run leaves nothing written.
    const committed = yield* draft.commit;
    return { ...committed, examples, aiDocs, markdown, checked };
  }).pipe(
    RepoError.draftFailed,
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
