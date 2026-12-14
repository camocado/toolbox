/**
 * The rules of `ai-doc check`: what the AI docs point at is there, and each
 * router links to what is beside it.
 */
import { Array, Effect, Path, PathFilter, Result } from "effect";
import * as Draft from "@camocado/clikit/Draft";
import * as Findings from "@camocado/clikit/Findings";
import * as Markdown from "./markdown.ts";
import * as Settings from "./settings.ts";

const ROUTER = "ROUTER.md";

/** Where a Repo keeps its skills, each in a folder of its name. */
const SKILL_FOLDERS = [".agents/skills", ".claude/skills"];

/**
 * What `check` covered.
 *
 * @internal
 */
export interface Checked {
  /** How many Markdown files it read. */
  readonly checked: number;
}

const isMarkdown = (file: string) => file.endsWith(".md");

/** Whether a file, from the root, is in what `patterns` match or under it. */
const coveredBy = (patterns: Settings.AiDocs) => {
  const filter = PathFilter.select(
    patterns.map((pattern) => PathFilter.include(pattern, { dot: true, subtree: "inherit" })),
  );
  return (file: string) => !PathFilter.excludes(filter, file);
};

/**
 * The path a URL leads to, from the file it is in; none for one on the web, with
 * any other scheme, or that is only a `#heading`.
 */
const pathOf = (url: string): ReadonlyArray<string> => {
  const [written = ""] = url.split("#");
  if (written === "" || /^([a-z][a-z0-9+.-]*:|\/\/)/i.test(written)) {
    return [];
  }
  // A `%` that encodes nothing is part of the name.
  return [
    Result.getOrElse(
      Result.try(() => decodeURIComponent(written)),
      () => written,
    ),
  ];
};

/**
 * What a router in `dir` must link to, from `dir`: every other Markdown file in
 * it, and every folder, with a `/` after it.
 */
const besideRouter = (options: {
  /** From the root, ending in `/`, or empty for the root. */
  readonly dir: string;
  readonly files: ReadonlyArray<string>;
}) => {
  const { dir, files } = options;
  const beside = files
    .filter((file) => file.startsWith(dir))
    .flatMap((file) => {
      const [first = "", ...deeper] = file.slice(dir.length).split("/");
      if (deeper.length > 0) return [`${first}/`];
      return isMarkdown(first) && first !== ROUTER ? [first] : [];
    });
  return Array.dedupe(beside);
};

/**
 * Checks every Markdown file the `aiDocs` setting covers, and reports what is
 * wrong to `Findings`. `kept` is every file in the Repo git doesn't ignore, from
 * the root.
 *
 * @internal
 */
export const check = Effect.fn("AiDocs.check")(function* (options: {
  readonly root: string;
  readonly kept: ReadonlyArray<string>;
}) {
  const { root, kept } = options;
  const { aiDocs } = yield* Settings.Current;
  const draft = yield* Draft.Draft;
  const findings = yield* Findings.Findings;
  const path = yield* Path.Path;
  const exists = (file: string) => draft.exists(path.join(root, file));

  const files = yield* Effect.filter(
    // By code point, not locale, so the order is the same on every machine.
    kept.filter((file) => !file.split("/").includes("node_modules")).toSorted(),
    exists,
    { concurrency: 16 },
  );
  const docs = files.filter(isMarkdown).filter(coveredBy(aiDocs));
  const skillFolders = yield* Effect.filter(SKILL_FOLDERS, exists);

  for (const doc of docs) {
    const location = path.join(root, doc);
    const dir = path.dirname(location);
    const { links, images, skills } = Markdown.pointersIn(yield* draft.readFileString(location));

    const reportMissing = Effect.fnUntraced(function* (says: string, url: string) {
      for (const to of pathOf(url)) {
        if (!(yield* draft.exists(path.resolve(dir, to)))) {
          yield* findings.report({
            location,
            problem: `${says} ${url}, which doesn't exist`,
            fix: Findings.manual("point it at a file that exists, or remove it"),
          });
        }
      }
    });
    yield* Effect.forEach(links, (url) => reportMissing("links to", url), { discard: true });
    yield* Effect.forEach(images, (url) => reportMissing("shows the image", url), {
      discard: true,
    });

    if (skillFolders.length > 0) {
      for (const name of skills) {
        const found = yield* Effect.filter(skillFolders, (folder) =>
          exists(`${folder}/${name}/SKILL.md`),
        );
        if (found.length === 0) {
          yield* findings.report({
            location,
            problem: `names the skill [[${name}]], which doesn't exist`,
            fix: Findings.manual("name a skill that exists, or remove it"),
          });
        }
      }
    }

    if (path.basename(doc) === ROUTER) {
      const linked = links.flatMap(pathOf).map((to) => path.resolve(dir, to));
      const isLinked = (beside: string) => {
        const target = path.join(dir, beside);
        return beside.endsWith("/")
          ? linked.some(
              (to) =>
                to === path.resolve(target) ||
                (to.startsWith(target) && path.basename(to) === ROUTER),
            )
          : linked.includes(target);
      };
      for (const beside of besideRouter({ dir: doc.slice(0, -ROUTER.length), files })) {
        if (!isLinked(beside)) {
          yield* findings.report({
            location,
            problem: `has no link to ./${beside}`,
            fix: Findings.manual("add one, saying what it holds and when to open it"),
          });
        }
      }
    }
  }
  return { checked: docs.length } satisfies Checked;
});
