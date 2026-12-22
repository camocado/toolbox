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
import * as Manifest from "./Manifest.ts";
import * as Markdown from "./internal/markdown.ts";
import * as Workspaces from "./Workspaces.ts";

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
  /** Its folder, from the root. */
  readonly dir: string;
  /** Whether it ships `target`, from the root and under `dir`: a folder ships when a file in it does. */
  readonly ships: (target: string) => boolean;
}

/**
 * Each public package under `packages/`, as its manifest says npm packs it.
 * One whose manifest can't be read packs every file. A manifest in a folder of
 * another package, such as a test's fixture, is no package of its own: it
 * ships, or doesn't, with the outer one. `files` is every file that counts,
 * from the root.
 */
const publicPackages = Effect.fnUntraced(function* (options: {
  readonly root: string;
  readonly files: ReadonlyArray<string>;
}) {
  const { root, files } = options;
  const draft = yield* Draft.Draft;
  const path = yield* Path.Path;
  const folders = files
    .filter((file) => file.startsWith(`${Workspaces.MANAGED}/`) && file.endsWith("/package.json"))
    .map((file) => file.slice(0, -"/package.json".length));
  const outermost = folders.filter((dir) => !folders.some((other) => dir.startsWith(`${other}/`)));
  const packages = yield* Effect.forEach(
    outermost,
    (dir) =>
      Effect.gen(function* () {
        const text = yield* draft.readFileString(path.join(root, dir, "package.json"));
        const manifest = Option.getOrElse(Manifest.parse(text), (): Manifest.Manifest => ({}));
        if (manifest.private === true) {
          return [];
        }
        const packlist = Packlist.fromManifest(manifest);
        const shipped = files.filter(
          (file) => file.startsWith(`${dir}/`) && packlist.includes(file.slice(dir.length + 1)),
        );
        const ships = (target: string) =>
          target === dir ||
          packlist.includes(target.slice(dir.length + 1)) ||
          shipped.some((file) => file.startsWith(`${target}/`));
        return [{ dir, ships } satisfies Package];
      }),
    { concurrency: 1 },
  );
  return packages.flat();
});

/**
 * The public package `file`, from the root, ships in. Its Usage docs always
 * count, even when `files` leaves them out, which `pkg check` reports.
 */
const shipsIn = (options: {
  readonly file: string;
  readonly packages: ReadonlyArray<Package>;
}): Option.Option<Package> =>
  Array.findFirst(
    options.packages,
    ({ dir, ships }) =>
      options.file.startsWith(`${dir}/`) &&
      (options.file.startsWith(`${dir}/${Fragments.USAGE_DOCS}`) || ships(options.file)),
  );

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
  const fromRoot = (target: string) =>
    BuildConfig.toPosix({ path, relative: path.relative(root, target) });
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
        Option.exists(
          shipped,
          ({ dir }) => !AiDocsRouter.isWithin({ path, target, folder: path.join(root, dir) }),
        )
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
      } else if (Option.exists(shipped, ({ ships }) => !ships(fromRoot(target)))) {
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
  const packages = yield* publicPackages({ root, files });
  for (const file of markdown) {
    const location = path.join(root, file);
    const text = yield* draft.readFileString(location);
    yield* checkPaths({ root, location, text, package: shipsIn({ file, packages }) });
  }
  return { checked: markdown.length } satisfies Checked;
});
