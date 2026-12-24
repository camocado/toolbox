/**
 * What a Repo's folders for AI docs and for work are named, by convention. Where
 * its packages and apps are is in `Workspaces.ts`, and its skills in `Skills.ts`.
 */

/** Where a Repo keeps its own AI docs, from the root. */
export const AI_DOCS = "ai-docs";

/** Where a Repo keeps its areas, from the root, each in a folder of its name. */
export const WORK = "work";

/** Where an area keeps its AI docs, from its folder. */
export const AREA_AI_DOCS = "_ai-docs";

/** Where the ADRs every area shares are, from `work/`. */
export const ADRS = "_adrs";

/**
 * The folders whose files only pass through: every area gets each of them, git
 * keeps nothing in an area's, and `ai-doc clean` empties them there and in
 * `ai-docs/`, each by the name of the flag that chooses it.
 */
export const EMPTIED = { inbox: "_inbox", outbox: "_outbox", tmp: "_tmp" } as const;

/** A folder `ai-doc clean` empties. */
export type Emptied = (typeof EMPTIED)[keyof typeof EMPTIED];

/** The one file that stays in an emptied folder: it keeps the folder in git. */
export const KEPT = ".gitkeep";
