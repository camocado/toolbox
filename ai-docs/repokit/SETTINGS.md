# Settings

`.rk/settings.json`, committed at the root, one file for everyone. Its fields are `Settings.File` in `repo/Settings.ts`, all required.

- **Where packages and AI docs are is a convention, not a setting** ([ADR-0007](../_adrs/0007-every-repo-has-one-layout.md)).
- **The file marks the root**, as rk's `rootMarker` ([ADR-0008](../_adrs/0008-settings-file-marks-a-repo.md)). Without it, a bare group fails with `NotSetUp` too.
- **The Repo loads per command** (`Rk.make`, not `Command.provide` on the root), so a command's check for the settings file, or `init`'s that it isn't inside a Repo, comes before the Repo loads.
- **`init` never takes a suggestion unconfirmed**: a scope in use is only offered as the starting answer, and without a terminal a setting with no answer fails naming its flag.
- **`init` ends by suggesting `skills sync`** whenever repokit's Package skill, `camocado-repokit`, is in neither `.agents/skills/` nor `.claude/skills/`, on a Repo already set up too, and syncs nothing ([ADR-0010](../_adrs/0010-a-package-ships-its-own-skill.md)). A skill installed for the user, outside the Repo, isn't seen.
- **The compiler settings are read from the root manifest, never asked**: `tsrs` when listed, even beside `typescript`, else `tsc`, and `effectTsGo` when `@effect/tsgo` is listed (`repo/TsCompiler.ts`). The manifest, not `node_modules`, so it works before an install and isn't fooled by a compiler a dependency brings. Nothing falls back to `tsc`.
- **A missing tool** is reported by `jsdoc check` and `dts check` as a Finding on the settings file, not as a failure, so `doctor` goes on with its other checks.
- **The file goes through the Draft** (`repo/SettingsFile.ts`), so setup runs no tool. `init` fills in a missing setting but never overwrites a malformed one.
- **Its `$schema`** is `settings.schema.json`, derived from `Settings.File`; `test/settingsSchema.test.ts` fails when the two differ. A pattern reaches the JSON Schema only with the `u` flag.
- **Each setting's flag is declared once**, in `commands/internal/settingFlags.ts`.
