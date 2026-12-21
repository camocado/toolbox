# @camocado/oxlint

The Usage docs of `@camocado/oxlint`: oxlint rules, as the `camocado` plugin, that keep a Repo's packages apart, keep public modules public, keep tests running, and hold Effect code to the form Effect's own modules use. Its [README](../README.md) says how to install it, how to turn it on, and what each rule catches: read it first. These files hold what an agent needs on top, to fix what the rules report.

<!-- router -->
- [GLOSSARY.md](./GLOSSARY.md): the words the rules' messages use. Read before fixing what a rule reports in one of them.
- [RULES.md](./RULES.md): for each rule, which fix to pick, and when turning it off is right. Open when `vp lint` reports a `camocado/` rule.
- [effectForms.ts](./effectForms.ts): a tagged error, a type ID and a context key in the form `tagged-errors`, `effect-ids` and `type-id-identity` want.
<!-- /router -->
