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
import * as Git from "@camocado/clikit/repo/Git";
import * as Packlist from "@camocado/clikit/repo/Packlist";
import type * as Repo from "@camocado/clikit/repo/Repo";
import * as Markdown from "./internal/markdown.ts";
import * as Paths from "./internal/paths.ts";
import * as Members from "./Members.ts";
import * as Packages from "./Packages.ts";
import * as Skills from "./Skills.ts";

/**
 * What `check` covered.
 */
export interface Checked {
  /** How many Markdown files it read. */
  readonly checked: number;
}

/** A public package, by what it ships. */
interface Package {
  /** Where it is. */
  readonly dir: Repo.Dir;
  /** Whether it ships `target`, from the root and in `dir`: a folder ships when a file in it does. */
  readonly ships: (target: string) => boolean;
}

/**
 * Gives the public package a file, from the root, ships in; none for one that
 * ships nowhere. The package is the managed one whose folder is nearest above
 * it, so a manifest that is no package of the Repo, such as a test fixture's,
 * counts for nothing. `files` is every file that counts, from the root.
 */
const shipping = Effect.fnUntraced(function* (files: ReadonlyArray<string>) {
  const repo = yield* Packages.current;
  const nearestFirst = Packages.managed(repo).among.toSorted(
    (a, b) => b.dir.absolute.length - a.dir.absolute.length,
  );
  const packages = nearestFirst.map((member) => {
    const { dir } = member;
    const packlist = Packlist.fromManifest(member.manifest);
    const packs = (file: string) => packlist.includes(file.slice(dir.relative.length + 1));
    const shipped = files.filter(
      (file) => Paths.isWithin({ target: file, folder: dir.relative }) && packs(file),
    );
    return {
      dir,
      isPrivate: Packages.isPrivate(member),
      ships: (target: string) =>
        target === dir.relative ||
        packs(target) ||
        shipped.some((file) => Paths.isWithin({ target: file, folder: target })),
    };
  });
  return (file: string): Option.Option<Package> =>
    Array.findFirst(packages, ({ dir }) =>
      Paths.isWithin({ target: file, folder: dir.relative }),
    ).pipe(Option.filter(({ isPrivate, ships }) => !isPrivate && ships(file)));
});

/** Reports each link and image in `text`, a Markdown file's, that leads nowhere it may. */
const checkPaths = Effect.fnUntraced(function* (options: {
  /** The file, absolute. */
  readonly location: string;
  readonly text: string;
  /** The package it ships in: a link to what that doesn't ship works here, and breaks once it is installed. */
  readonly package: Option.Option<Package>;
}) {
  const { location, text, package: shipped } = options;
  const { root, dirOf } = yield* Members.Members;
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
      // A leading `/` is the Repo's root, as on GitHub and in an editor.
      const fromRoot = to.startsWith("/");
      const target = dirOf(
        fromRoot ? path.join(root, to) : path.resolve(path.dirname(location), to),
      );
      // By the absolute path: on another drive, there is none from the root.
      const isInRepo = yield* Paths.isWithinAbsolute({ target: target.absolute, folder: root });
      // Outside the Repo, what is there differs by machine.
      if (!isInRepo) {
        yield* findings.report({
          location,
          problem: `${says} ${url}, which is outside the repo`,
          fix: Findings.manual("point it at a file that exists, or remove it"),
        });
      } else if (fromRoot && Option.isSome(shipped)) {
        // Installed, a package has no Repo's root to start from.
        yield* findings.report({
          location,
          problem: `${says} ${url}, which starts from the repo's root, and the package ships without it`,
          fix: Findings.manual("link from this file's own folder, or use a full URL"),
        });
      } else if (
        Option.exists(
          shipped,
          ({ dir }) => !Paths.isWithin({ target: target.relative, folder: dir.relative }),
        )
      ) {
        yield* findings.report({
          location,
          problem: `${says} ${url}, which is outside the package`,
          fix: Findings.manual(
            "point it at a file in the package, which is all that ships, or remove it",
          ),
        });
      } else if (!(yield* draft.exists(target.absolute))) {
        yield* findings.report({
          location,
          problem: `${says} ${url}, which doesn't exist`,
          fix: Findings.manual("point it at a file that exists, or remove it"),
        });
      } else if (Option.exists(shipped, ({ ships }) => !ships(target.relative))) {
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
export const check = Effect.fn("MarkdownLinks.check")(function* () {
  const { root } = yield* Members.Members;
  const git = yield* Git.Git;
  const draft = yield* Draft.Draft;
  const path = yield* Path.Path;
  const files = yield* git.files;
  const markdown = files.filter((file) => Markdown.isFile(file) && !Skills.isInFolder(file));
  // Before the packages are listed, which runs the package manager.
  if (markdown.length === 0) {
    return { checked: 0 } satisfies Checked;
  }
  const shipsIn = yield* shipping(files);
  for (const file of markdown) {
    const location = path.join(root, file);
    const text = yield* draft.readFileString(location);
    yield* checkPaths({ location, text, package: shipsIn(file) });
  }
  return { checked: markdown.length } satisfies Checked;
});
