/**
 * What a file of the Repo is, by its path from the root: which are Markdown, and
 * which are in a skill folder.
 */

/**
 * Where a Repo keeps its skills, from the root, each in a folder of its name.
 *
 * @internal
 */
export const SKILL_FOLDERS = [".agents/skills", ".claude/skills"];

/**
 * Whether a file, from the root, is in a skill folder: skills are often copied in from elsewhere.
 *
 * @internal
 */
export const isInSkills = (file: string) =>
  SKILL_FOLDERS.some((folder) => file.startsWith(`${folder}/`));

/** @internal */
export const isMarkdown = (file: string) => file.endsWith(".md");
