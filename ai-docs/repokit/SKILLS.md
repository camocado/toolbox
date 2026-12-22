# Skills

`rk` writes one skill into a Repo, `camocado-toolbox`, which tells agents where the Usage docs of each installed `@camocado/*` package are. Why it is a skill, and what `rk` never writes, is [ADR-0010](../_adrs/0010-agents-find-usage-docs-through-a-skill.md). Its code is `repo/ToolboxSkill.ts`, and its text `templates/skills/camocado-toolbox/SKILL.md`.

- **Edit the template, never this Repo's copy**: `rk skill check --fix` writes over `.agents/skills/camocado-toolbox/SKILL.md`. `vpr build`, then run it, after changing the template.
- **`vp fmt` must leave the template as it is.** `rk` compares the text exactly and never formats the skill, but a Repo that formats its Markdown will, and the check would then report it stale each time. This Repo's config ignores Markdown, so check with one that doesn't.
- **A new Public package** goes in the template's list and its description, which is what loads the skill.
- **`.claude/skills` is read from the disk, not the Draft**, which can't tell a symlink from what it leads to. The check follows links even to a skill not written yet, so without `--fix` a missing skill is one Finding, not two. A link of `.claude`, of `.claude/skills` or of the skill's own folder all count. A copy doesn't, since nothing keeps it current.
- **`init` doesn't report a missing link**, so a Repo just set up fails `rk doctor` until a person makes it.
- **A folder holding only this skill isn't where a Repo keeps its skills**, so `ai-doc check` still checks no `[[skill]]` names in a Repo that keeps its own elsewhere.
