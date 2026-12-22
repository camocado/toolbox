/**
 * The rules of `md check`: each link and image in a Repo's Markdown leads to a
 * file or folder in it, and one in a file a public package ships leads to what
 * ships with it. They need nothing of a Repo's AI docs, whose own structure is
 * `ai-doc check`'s, in `AiDocs.ts`.
 */
import * as Array from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Draft from "@camocado/clikit/Draft";
import * as Findings from "@camocado/clikit/Findings";
import * as Packlist from "@camocado/clikit/repo/Packlist";
import * as AiDocsRouter from "./AiDocsRouter.ts";
import * as BuildConfig from "./internal/buildConfig.ts";
import * as Fragments from "./internal/fragments.ts";
import * as KeptFiles from "./internal/keptFiles.ts";
import * as Markdown from "./internal/markdown.ts";
import * as Packages from "./Packages.ts";

/**
 * What `check` covered.
 */
export interface Checked {
  /** How many Markdown files it read. */
  readonly checked: number;
}

/** Whether a file, from the root, is in a skill folder: skills are often copied in from elsewhere. */
const isInSkills = (file: string) =>
  KeptFiles.SKILL_FOLDERS.some((folder) => file.startsWith(`${folder}/`));

/** A public package, by what it ships. */
interface Package {
  /** Its folder, absolute. */
  readonly dir: string;
  /** Whether it ships `target`, absolute and in `dir`: a folder ships when a file in it does. */
  readonly ships: (target: string) => boolean;
}

/**
 * Gives the public package a file, absolute, ships in; none for one that ships
 * nowhere. The package is the managed one whose folder is nearest above it, so
 * a manifest that is no package of the Repo, such as a test fixture's, counts
 * for nothing. Its Usage docs always ship in it, even when `files` leaves them
 * out, which `pkg check` reports. `files` is every file that counts, absolute.
 */
const shipping = Effect.fnUntraced(function* (files: ReadonlyArray<string>) {
  const repo = yield* Packages.current;
  const { path } = repo;
  const nearestFirst = Packages.managed(repo).among.toSorted((a, b) => b.dir.length - a.dir.length);
  const packages = nearestFirst.map((member) => {
    const { dir } = member;
    const packlist = Packlist.fromManifest(member.manifest);
    const packs = (file: string) =>
      packlist.includes(BuildConfig.toPosix({ path, relative: path.relative(dir, file) }));
    const shipped = files.filter(
      (file) => AiDocsRouter.isWithin({ path, target: file, folder: dir }) && packs(file),
    );
    return {
      dir,
      isPrivate: Packages.isPrivate(member),
      ships: (target: string) =>
        target === dir ||
        packs(target) ||
        shipped.some((file) => AiDocsRouter.isWithin({ path, target: file, folder: target })),
    };
  });
  return (file: string): Option.Option<Package> =>
    Array.findFirst(packages, ({ dir }) =>
      AiDocsRouter.isWithin({ path, target: file, folder: dir }),
    ).pipe(
      Option.filter(
        ({ dir, isPrivate, ships }) =>
          !isPrivate &&
          (ships(file) ||
            AiDocsRouter.isWithin({
              path,
              target: file,
              folder: path.resolve(dir, Fragments.USAGE_DOCS),
            })),
      ),
    );
});

/** Reports each link and image in `text`, a Markdown file's, that leads nowhere it may. */
const checkPaths = Effect.fnUntraced(function* (options: {
  readonly root: string;
  /** The file, absolute. */
  readonly location: string;
  readonly text: string;
  /** The package it ships in: a link to what that doesn't ship works here, and breaks once it is installed. */
  readonly package: Option.Option<Package>;
}) {
  const { root, location, text, package: shipped } = options;
  const draft = yield* Draft.Draft;
  const findings = yield* Findings.Findings;
  const path = yield* Path.Path;
  const pointers = Markdown.pointersIn(text);
  const pointing = [
    ...pointers.links.map((url) => ({ url, says: "links to" })),
    ...pointers.images.map((url) => ({ url, says: "shows the image" })),
  ];
  for (const { url, says } of pointing) {
    for (const to of Markdown.pathOf(url)) {
      const target = path.resolve(path.dirname(location), to);
      // Outside the Repo, what is there differs by machine.
      if (!AiDocsRouter.isWithin({ path, target, folder: root })) {
        yield* findings.report({
          location,
          problem: `${says} ${url}, which is outside the repo`,
          fix: Findings.manual("point it at a file that exists, or remove it"),
        });
      } else if (
        Option.exists(shipped, ({ dir }) => !AiDocsRouter.isWithin({ path, target, folder: dir }))
      ) {
        yield* findings.report({
          location,
          problem: `${says} ${url}, which is outside the package`,
          fix: Findings.manual(
            "point it at a file in the package, which is all that ships, or remove it",
          ),
        });
      } else if (!(yield* draft.exists(target))) {
        yield* findings.report({
          location,
          problem: `${says} ${url}, which doesn't exist`,
          fix: Findings.manual("point it at a file that exists, or remove it"),
        });
      } else if (Option.exists(shipped, ({ ships }) => !ships(target))) {
        yield* findings.report({
          location,
          problem: `${says} ${url}, which the package doesn't ship`,
          fix: Findings.manual("point it at a file its files field lists, or add the file there"),
        });
      }
    }
  }
});

/**
 * Checks where every link and image leads in the Repo's Markdown files, less
 * those in its skill folders, and reports what is wrong to `Findings`.
 */
export const check = Effect.fn("MarkdownLinks.check")(function* <E, R>(options: {
  /** The Repo's root, absolute. */
  readonly root: string;
  /** Every file in the Repo git doesn't ignore, from the root. */
  readonly keptFiles: Effect.Effect<ReadonlyArray<string>, E, R>;
}) {
  const { root } = options;
  const draft = yield* Draft.Draft;
  const path = yield* Path.Path;
  const files = yield* KeptFiles.present(options);
  const markdown = files.filter((file) => KeptFiles.isMarkdown(file) && !isInSkills(file));
  // Before the packages are listed, which runs the package manager.
  if (markdown.length === 0) {
    return { checked: 0 } satisfies Checked;
  }
  const shipsIn = yield* shipping(files.map((file) => path.join(root, file)));
  for (const file of markdown) {
    const location = path.join(root, file);
    const text = yield* draft.readFileString(location);
    yield* checkPaths({ root, location, text, package: shipsIn(location) });
  }
  return { checked: markdown.length } satisfies Checked;
});
