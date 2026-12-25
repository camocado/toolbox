# Markdown

## `md check`

`md check` checks where the links and images in a Repo's Markdown lead, and nothing else (`repo/MarkdownLinks.ts`). It is apart from `ai-doc check` so that a Repo that keeps no AI docs can still run it, and so that each broken link is one Finding, from one command.

- **It reads every Markdown file git doesn't ignore**, wherever it is, less those in `.agents/skills/` and `.claude/skills/`, which are often copied in from another Repo. It always runs git, where `ai-doc check` runs none in a Repo with no folder AI docs could be in. Both list files through CliKit's `Git`.
- **Only inline links are checked**, `[text](path)`: Effect's `MarkdownParser` reads a reference link as text. It gives no line for a link either, so a Finding quotes the link as written, to search for. A link to the web is never followed, and a `#heading` isn't looked for.
- **A link to a path nothing can be at is a broken link**, such as one through a file: `Draft.exists` says nothing is there. A disk that won't say, as for a folder that can't be read, fails the check, since the file may be there.
- **A link that starts with `/` leads from the Repo's root**, as on GitHub and in an editor. In a file a Public package ships it is always a Finding, wherever it leads, since an installed package has no Repo's root.
- **A file a Public package ships links only to what ships with it.** A link from it elsewhere in the Repo, or to a file of the package its `files` field leaves out, resolves here and breaks once the package is installed, where an agent reads its README and Package skill from `node_modules`. A full URL is the way to point at anything else. This replaced the release check's test on the tarballs, so a link is caught before it is packed.
- **What a package ships is what CliKit's `repo/Packlist` says npm packs from its manifest**, and a folder ships when a file in it does. A private package ships nothing, and a file a Public one doesn't ship, such as notes beside its tests, stays in the Repo, so either may link anywhere in it.
- **A package is one the Repo lists**, and a file is in the one whose folder is nearest above it. A manifest the Repo doesn't list, such as a test fixture's, makes no package: its files ship, or don't, with the package they are in.
