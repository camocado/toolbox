# The toolbox skill

`packages/repokit/skill/SKILL.md` is the `camocado-toolbox` skill, which tells agents in other Repos where the Usage docs of each `@camocado/*` package are. People install it from this Repo with `vpx skills add camocado/toolbox`, and `rk init` suggests that. Why is [ADR-0010](../_adrs/0010-agents-find-usage-docs-through-a-skill.md).

- **`.claude-plugin/marketplace.json` is what leads the skills CLI to it**, since `packages/repokit/skill/` isn't a folder it searches. The manifest only adds skills: it hides none.
- **`skills-lock.json` is what hides the vendored skills** in `.agents/skills/`: the CLI offers none the lock lists as installed from elsewhere. A skill written there by hand isn't in the lock, so give it `metadata: { internal: true }` in its frontmatter. The release check fails when anything but this skill would install.
- **It ships in no tarball**: repokit's `files` leaves `skill/` out.
- **A new Public package** goes in its list and in its description, which is what loads it. The release check fails until the list has it.
