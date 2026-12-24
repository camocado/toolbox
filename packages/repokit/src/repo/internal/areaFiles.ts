/**
 * The files `ai-doc area add` creates: an area's own, and those of `work/`
 * that come with the first area. Each is text by its path inside its folder,
 * with `/` between segments; a `.gitkeep` is empty, so git keeps its folder.
 * Each router has a description a person can rewrite or have an agent
 * expand, as every router `rk` writes does (`AiDocsRouter.make`).
 */
import type * as Model from "../Model.ts";
import * as AiDocsRouter from "../AiDocsRouter.ts";
import * as Folders from "../Folders.ts";

/** A folder's files: each one's text, by its path inside the folder. */
type Files = Readonly<Record<string, string>>;

/** `client-work` as a heading: `Client work`. */
const titleOf = (name: Model.AreaName) =>
  `${name.charAt(0).toUpperCase()}${name.slice(1).replaceAll("-", " ")}`;

/** What every area has beside its AI docs, by name: `work/`'s glossary says what each is for. */
const AREA_FOLDERS = Object.values(Folders.EMPTIED)
  .map((folder) => `\`${folder}/\``)
  .join(", ")
  .replace(/, (?=[^,]*$)/, " and ");

/**
 * The router of `work/` itself, which the first area's entry is added to. It
 * links to the glossary, `workGlossary`, which comes with it.
 *
 * @internal
 */
export const workRouter: AiDocsRouter.Template = {
  title: "Work",
  intro: `The work in this Repo that isn't code, by area: each area is a folder here, \`work/<area>/\`, with its own AI docs in \`_ai-docs/\`, and its own ${AREA_FOLDERS}, which the glossary describes. What every area shares is here: open an area's router before working in that area.`,
  description: [],
  hint: "Say what work this Repo holds beyond its code, and what an agent should know before working in any area.",
  entries: [
    "- [GLOSSARY.md](./GLOSSARY.md): terms that mean the same thing in every area, the folders each area has among them. Read before an area's own glossary.",
  ],
};

/**
 * The glossary of `work/` itself. It says what an area's folders are for, once,
 * so neither router repeats it.
 *
 * @internal
 */
export const workGlossary = `# Work

## Language

**Inbox**:
An area's \`_inbox/\`: files that come in to be worked on, such as a filled-in questionnaire. Git keeps none of them, and \`rk ai-doc clean\` empties it.
_Avoid_: input, uploads

**Outbox**:
An area's \`_outbox/\`: finished files a person takes out of the work to act on, such as one to send or sign, and deletes once acted on. Git keeps none of them, and \`rk ai-doc clean\` empties it.
_Avoid_: output, exports

**Temp folder**:
An area's \`_tmp/\`: throwaway files from agents' sessions, such as drafts and one-off scripts. Nothing in it is knowledge, git keeps none of it, and \`rk ai-doc clean\` empties it.
_Avoid_: scratch, cache
`;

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
    [`${Folders.AREA_AI_DOCS}/${AiDocsRouter.FILE}`]: AiDocsRouter.make({
      title,
      intro: `The AI docs of the ${name} area, \`work/${name}/\`. It has its own ${AREA_FOLDERS} folders for work in this area.`,
      description: [purpose],
      hint: `rk wrote this from the purpose the area was added with. Say more of what the ${name} area is for, who it serves, and what an agent should know before working in it.`,
      entries: [
        `- [GLOSSARY.md](./GLOSSARY.md): terms specific to ${name}. Read before naming a concept here.`,
      ],
    }),
    [`${Folders.AREA_AI_DOCS}/GLOSSARY.md`]: `# ${title}

## Language
`,
    ...Object.fromEntries(
      Object.values(Folders.EMPTIED).map((folder) => [`${folder}/${Folders.KEPT}`, ""]),
    ),
  };
};
