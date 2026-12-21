/**
 * The files `ai-doc area add` creates: an area's own, and those of `work/`
 * that come with the first area. Each is text by its path inside its folder,
 * with `/` between segments; a `.gitkeep` is empty, so git keeps its folder.
 * Each router opens with a description a person can rewrite or have an agent
 * expand, as every router `rk` writes does (`Routers.make`).
 */
import type * as Model from "./model.ts";
import * as Routers from "./routers.ts";

/** A folder's files: each one's text, by its path inside the folder. */
type Files = Readonly<Record<string, string>>;

/** `client-work` as a heading: `Client work`. */
const titleOf = (name: Model.AreaName) =>
  `${name.charAt(0).toUpperCase()}${name.slice(1).replaceAll("-", " ")}`;

/** What every area has beside its AI docs, as both routers say. */
const AREA_FOLDERS =
  "`_inbox/` for files that come in to be worked on, `_outbox/` for finished files a person takes out to act on, and `_tmp/` for throwaway files. Git keeps none of what is in them.";

/**
 * The files of `work/` itself. Each area's entry goes in its router, after
 * the glossary's.
 *
 * @internal
 */
export const work: Files = {
  [Routers.ROUTER]: Routers.make({
    title: "Work",
    description: [
      "The work in this Repo that isn't code, by area: each area is a folder here, `work/<area>/`, with its own AI docs in `_ai-docs/`, and " +
        AREA_FOLDERS,
      "What every area shares is here, such as the glossary below. Each entry says what it holds and when to open it: open an area's router before working in that area.",
    ],
    hint: "rk wrote this description as a start. Say what work this Repo holds beyond its code, and what an agent should know before working in any area.",
    entries: [
      "- [GLOSSARY.md](./GLOSSARY.md): terms that mean the same thing in every area. Read before an area's own glossary.",
    ],
  }),
  "GLOSSARY.md": `# Work

## Language
`,
};

/**
 * The files of the area named `name`, in `work/<name>/`, whose router says it
 * is for `purpose`.
 *
 * @internal
 */
export const area = (options: {
  readonly name: Model.AreaName;
  readonly purpose: Model.AreaPurpose;
}): Files => {
  const { name, purpose } = options;
  const title = titleOf(name);
  return {
    [`_ai-docs/${Routers.ROUTER}`]: Routers.make({
      title,
      description: [
        `The AI docs of the ${name} area, \`work/${name}/\`: ${purpose}`,
        `Beside this folder are the area's ${AREA_FOLDERS} What every area shares is in \`work/\`'s router. Each entry says what it holds and when to open it.`,
      ],
      hint: `rk wrote this description from the purpose the area was added with. Say more of what the ${name} area is for, who it serves, and what an agent should know before working in it.`,
      entries: [
        `- [GLOSSARY.md](./GLOSSARY.md): terms specific to ${name}. Read before naming a concept here.`,
      ],
    }),
    "_ai-docs/GLOSSARY.md": `# ${title}

## Language
`,
    "_inbox/.gitkeep": "",
    "_outbox/.gitkeep": "",
    "_tmp/.gitkeep": "",
  };
};
