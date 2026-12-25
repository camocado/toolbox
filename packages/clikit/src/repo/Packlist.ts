/**
 * Which files npm packs from a package: those its manifest's `files` lists,
 * read as npm reads it, and those npm packs whatever `files` says. It reads no
 * disk: a CLI decodes the manifest and asks about each file by its path in the
 * package.
 *
 * **Gotchas**
 *
 * A package with no `files` packs every file but what `.npmignore`, or else
 * `.gitignore`, leaves out, which this module doesn't read: it says every file
 * is packed. Nor does it leave out what npm never packs, such as
 * `node_modules/`.
 *
 * @since 1.0.0
 */
import * as Array from "effect/Array";
import * as PathFilter from "effect/PathFilter";
import * as Result from "effect/Result";
import type * as PackageJson from "./PackageJson.ts";

/**
 * Which files npm packs from one package.
 *
 * @category models
 * @since 1.0.0
 */
export interface Packlist {
  /**
   * Whether npm packs `file`, by its path from the package's folder with `/`
   * between segments, such as `docs/GUIDE.md`.
   */
  readonly includes: (file: string) => boolean;
}

/** What npm packs from a package's folder whatever `files` says: the manifest, the README and the license. */
const ALWAYS = /^(?:package\.json|(?:readme|licen[cs]e|copying)(?:\.[^/]*)?)$/i;

/** A path as written in a manifest, such as `./bin/cli.mjs`, as one from the package's folder. */
const fromFolder = (written: string) => written.replace(/^\.?\/+/, "").replace(/\/+$/, "");

/** The files the manifest names to run: its `main`, and each `bin`. */
const runFiles = (manifest: PackageJson.PackageJson) => {
  const { main, bin } = manifest;
  const bins = bin === undefined ? [] : typeof bin === "string" ? [bin] : Object.values(bin);
  return Array.map([...(main === undefined ? [] : [main]), ...bins], fromFolder);
};

/**
 * The filter `files` gives, which keeps what it lists and everything in a
 * folder it lists, and leaves out what a `!` pattern names: in any folder, for
 * one with no `/` before its end. A pattern that leaves the package, which npm can't
 * follow either, is left out.
 */
const filterOf = (files: ReadonlyArray<string>) =>
  PathFilter.select(
    files.flatMap((written) => {
      const negated = written.startsWith("!");
      const pattern = fromFolder(negated ? written.slice(1) : written);
      const rule = Result.try(() =>
        negated
          ? PathFilter.exclude(/\/./.test(written) ? pattern : `**/${pattern}`, {
              subtree: "inherit",
            })
          : PathFilter.include(pattern, { subtree: "inherit", dot: true }),
      );
      return Result.isSuccess(rule) ? [rule.success] : [];
    }),
  );

/**
 * Which files npm packs from the package whose manifest is `manifest`.
 *
 * **Details**
 *
 * With `files`, npm packs what it lists, a folder and everything in it
 * included, and what npm packs whatever it says: `package.json`, the README
 * and the license, in the package's folder, and the files `main` and `bin`
 * name. Without `files`, it packs every file.
 *
 * **Example** (Asking about a link in a package's docs)
 *
 * ```ts
 * import * as Packlist from "@camocado/clikit/repo/Packlist"
 *
 * const packlist = Packlist.fromManifest({ files: ["dist", "docs/"] })
 * const shipped = packlist.includes("docs/GUIDE.md")
 * // => true
 * const left = packlist.includes("test/fixtures/a.json")
 * // => false
 * ```
 *
 * @category constructors
 * @since 1.0.0
 */
export const fromManifest = (manifest: PackageJson.PackageJson): Packlist => {
  const { files } = manifest;
  if (files === undefined) {
    return { includes: () => true };
  }
  const filter = filterOf(files);
  const run = runFiles(manifest);
  return {
    includes: (file) =>
      ALWAYS.test(file) || run.includes(file) || !PathFilter.excludes(filter, file),
  };
};
