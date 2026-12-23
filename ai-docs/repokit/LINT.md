# Lint comments

## `lint check`

`lint check` reports each comment that turns off every lint rule, or `camocado/disable-reasons` (`repo/DisableComments.ts`). It runs no linter.

- **It is outside lint because lint can't do it.** `/* oxlint-disable */` silences every rule in the file, ours included, and `// oxlint-disable-line` every rule on its line. oxlint's rule tester obeys no such comment, so a rule's test passes on cases real `vp lint` never reports: try those with `vp lint`.
- **A reason doesn't excuse a blanket comment.** It would still cover code added later, such as an internal import that owes a reason of its own.
- **Whether a comment that names its rules has a reason is `disable-reasons`'s to report**, so a Repo without `@camocado/oxlint` isn't held to it.
- **It reads comments as oxlint does**, found by running oxlint 1.98.0 on each form: `/** oxlint-disable */` turns nothing off, a reason starts at any `--` or at a dash on its own, rules are split at spaces as well as commas, and only the full name `camocado/disable-reasons` turns that rule off.
- **Vite's `parseSync` finds the comments** (`repo/internal/sourceComments.ts`): the lint rules' own tests hold these comments in strings, which a search of the text would report, and a tokenizer, `js-tokens`, misread `<T,>` in a `.tsx` file and `n! / 2`. It is Oxc's parser, as oxlint's is. It is native, so `rk` loads it from the Repo's `vite-plus`, which `rk` needs there anyway, and reports a Finding when it can't. Effect has no parser that keeps comments.
- **A file that doesn't parse is passed over**, since lint and the compiler fail on it.
- **It reads every JavaScript and TypeScript file git doesn't ignore**, less those in the skill folders. It doesn't read the lint config, so a file in its `ignorePatterns` is still checked, and it doesn't read the scripts in `.vue`, `.svelte` and `.astro` files.
