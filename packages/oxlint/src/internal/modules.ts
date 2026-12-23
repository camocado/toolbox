/**
 * The module a file is, in its package's `src/`: its path there, whether it
 * is public, and the package's public modules. Those are a Library's or a
 * CLI's files outside `internal/` that are no entry point or test, whatever
 * their case, which `unicorn/filename-case` checks. Others import only a Library's;
 * an app has none.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import * as Packages from "./packages.ts";

/**
 * A module in a package's `src/`.
 *
 * @internal
 */
export interface Module {
  /** The package's name. */
  readonly packageName: string;
  /** The package's kind: others import a public module only of a Library. */
  readonly kind: Packages.PackageKind;
  /** Its path under `src/`, with `/` and no extension: `Ask`, `cli/Prompt`, `internal/spacing`. */
  readonly path: string;
  /** Whether it is one of the package's public modules. */
  readonly isPublic: boolean;
  /** Reads the package's public modules from disk, by path, as `path` gives them. */
  readonly publicModules: () => ReadonlySet<string>;
  /** The namespace it is imported as: `Spacing` for `internal/spacing.ts`. */
  readonly namespace: string;
}

const ENTRY_POINTS: ReadonlySet<string> = new Set(["index", "bin"]);

/** The name a file's module has, up to its first dot: `Draft` for `Draft.test.ts`. */
const nameOf = (file: string) => path.basename(file).split(".", 1)[0] ?? "";

/** Walks `src` each time it is called, which is only for an ID in an internal module. */
const publicModulesIn = (src: string): ReadonlySet<string> => {
  const found = new Set<string>();
  const visit = (dir: string, prefix: ReadonlyArray<string>) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (entry.name !== "internal") visit(path.join(dir, entry.name), [...prefix, entry.name]);
      } else if (entry.name.endsWith(".ts") && !entry.name.endsWith(".d.ts")) {
        const name = nameOf(entry.name);
        if (!ENTRY_POINTS.has(name) && entry.name === `${name}.ts`) {
          found.add([...prefix, name].join("/"));
        }
      }
    }
  };
  visit(src, []);
  return found;
};

/**
 * Where a file is in its package's `src/`, an entry point included.
 */
interface Source {
  /** The package's `src/`. */
  readonly src: string;
  /** The package's name, when its manifest has one. */
  readonly packageName: string | undefined;
  /** The package's kind. */
  readonly kind: Packages.PackageKind;
  /** The folders it is in under `src/`, outermost first. */
  readonly folders: ReadonlyArray<string>;
  /** Its name, up to its first dot. */
  readonly name: string;
  /** Whether none of its folders is an `internal/`. */
  readonly outsideInternal: boolean;
}

/**
 * Where `filename` is in its package's `src/`, or `undefined` for a file
 * outside one, a declaration file, a test, or a package whose `package.json`
 * can't be read.
 */
const sourceAt = (filename: string): Source | undefined => {
  const owner = Packages.ownerOf(path.dirname(filename));
  if (owner === undefined || filename.endsWith(".d.ts") || Packages.isTest(filename)) {
    return undefined;
  }
  const [root, ...folders] = Packages.segmentsIn(owner, filename).slice(0, -1);
  if (root !== "src") return undefined;
  const listing = Packages.listingOf(owner);
  if (listing === undefined) return undefined;
  return {
    src: path.join(owner, "src"),
    packageName: listing.name,
    kind: listing.kind,
    folders,
    name: nameOf(filename),
    outsideInternal: !folders.includes("internal"),
  };
};

/**
 * The module `filename` is, or `undefined` for a file outside a named
 * package's `src/`, a declaration file, a test or an entry point.
 *
 * @internal
 */
export const moduleAt = (filename: string): Module | undefined => {
  const source = sourceAt(filename);
  if (source?.packageName === undefined || ENTRY_POINTS.has(source.name)) return undefined;
  const { src, packageName, kind, folders, name, outsideInternal } = source;
  return {
    packageName,
    kind,
    path: [...folders, name].join("/"),
    isPublic: kind !== "app" && outsideInternal,
    publicModules: () => (kind === "app" ? new Set<string>() : publicModulesIn(src)),
    namespace: name
      .split("-")
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(""),
  };
};

/**
 * Whether `filename` is an entry point of a Library, `index.ts` at the root
 * of its `src/` or of a folder outside `internal/`: what a consumer imports
 * the package, or a part of it, by.
 *
 * @internal
 */
export const isLibraryEntryPoint = (filename: string): boolean => {
  const source = sourceAt(filename);
  return source?.kind === "library" && source.outsideInternal && source.name === "index";
};
