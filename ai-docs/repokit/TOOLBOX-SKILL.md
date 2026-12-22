# The toolbox skill

What it takes for the skills CLI to install `packages/repokit/skill/`, and nothing else, from this Repo. [ADR-0010](../_adrs/0010-a-package-ships-its-own-skill.md) replaces this skill with one in each package, and this page goes with it.

- **`.claude-plugin/marketplace.json` keeps it found.** `packages/repokit/skill/` isn't a folder the CLI searches first: it looks through the whole Repo only when those folders offer nothing, so without the manifest one other skill on offer would hide this one. No test notices a broken manifest until then. The manifest only adds skills: it hides none. Its plugin's `source` is the skill's own folder: with `packages/repokit` as the source, the CLI would offer what that folder's `skills/` holds too, a copy of repokit's Package skill from `main`.
- **`skills-lock.json` is what hides the vendored skills** in `.agents/skills/`: the CLI offers none the lock lists as installed from elsewhere. A skill written there by hand isn't in the lock, so give it `metadata: { internal: true }` in its frontmatter. The release check fails when anything but this skill would install.
- **It ships in no tarball**: repokit's `files` leaves `skill/` out.
- **A new Public package** goes in its list and in its description, which is what loads it. The release check fails until both have it.
