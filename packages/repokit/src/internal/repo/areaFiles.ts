/**
 * The files `ai-doc area add` creates: an area's own, and those of `work/`
 * that come with the first area. Each is text by its path inside its folder,
 * with `/` between segments; a `.gitkeep` is empty, so git keeps its folder.
 */
import type * as Model from "./model.ts";

/** A folder's files: each one's text, by its path inside the folder. */
type Files = Readonly<Record<string, string>>;

/** `client-work` as a heading: `Client work`. */
const titleOf = (name: Model.AreaName) =>
  `${name.charAt(0).toUpperCase()}${name.slice(1).replaceAll("-", " ")}`;

/**
 * The files of `work/` itself. Its router's `## Areas` is where each area's
 * line goes.
 *
 * @internal
 */
export const work: Files = {
  "ROUTER.md": `# Work

- [GLOSSARY.md](./GLOSSARY.md): terms that mean the same thing in every area. Read before an area's own glossary.

## Areas
`,
  "GLOSSARY.md": `# Work

## Language
`,
};

/**
 * The files of the area named `name`, in `work/<name>/`.
 *
 * @internal
 */
export const area = (name: Model.AreaName): Files => {
  const title = titleOf(name);
  return {
    "_ai-docs/ROUTER.md": `# ${title}

- [GLOSSARY.md](./GLOSSARY.md): terms specific to ${name}. Read before naming a concept here.
`,
    "_ai-docs/GLOSSARY.md": `# ${title}

## Language
`,
    "_inbox/.gitkeep": "",
    "_outbox/.gitkeep": "",
    "_tmp/.gitkeep": "",
  };
};
