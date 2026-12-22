/**
 * `skill check`, which keeps the `camocado-toolbox` skill as repokit ships it.
 */
import * as Effect from "effect/Effect";
import * as Command from "effect/cli/Command";
import * as Check from "@camocado/clikit/Check";
import * as Draft from "@camocado/clikit/Draft";
import * as Output from "@camocado/clikit/Output";
import * as Repo from "../repo/Repo.ts";
import * as RepoError from "../repo/RepoError.ts";
import * as ToolboxSkill from "../repo/ToolboxSkill.ts";
import * as Options from "./internal/options.ts";
import * as PlanOutput from "./internal/planOutput.ts";

/** What `--fix` changed, then what holds for the skill. */
export const text = Effect.fnUntraced(function* (result: Draft.Committed) {
  const { tag } = yield* PlanOutput.show;
  return [
    ...(yield* Draft.outputText(result)),
    `${tag("pass", "success")} The ${ToolboxSkill.NAME} skill is current, and ${ToolboxSkill.CLAUDE_FOLDER} leads to it`,
  ];
});

/** The `skill check` command. */
export const check = Command.make("check", { fix: Check.flag }, () =>
  Effect.gen(function* () {
    const repo = yield* Repo.Repo;
    const draft = yield* Draft.Draft;
    yield* repo.checkSkill;
    return yield* draft.commit;
  }).pipe(
    RepoError.draftFailed,
    Check.failOnFindings,
    Output.command({ result: Draft.Committed, text }),
  ),
).pipe(
  Check.provide,
  Command.withDescription(
    `Check that the repo has the ${ToolboxSkill.NAME} skill in ${ToolboxSkill.WRITTEN_TO}/ as this rk ships it, which tells agents where the docs of @camocado/* packages are, and that ${ToolboxSkill.CLAUDE_FOLDER} leads to it, so Claude Code sees it. --fix writes the skill; the link is yours to make`,
  ),
  Options.examples([
    { args: "", description: "List what is out of place, and change nothing (CI)" },
    { args: "--fix", description: "Write the skill when it is missing or stale" },
  ]),
);
