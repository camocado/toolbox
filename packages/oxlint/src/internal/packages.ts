/**
 * Which package a file belongs to, and what that package's `package.json`
 * says. A package is the nearest directory with a `package.json`, so a
 * package nested in another, such as a Starter, is its own.
 *
 * An editor lints in one process for as long as it is open, so what is on disk
 * is looked at each time: only a `package.json` that hasn't changed is
 * remembered.
 */
import * as fs from "node:fs";
import * as path from "node:path";

/**
 * The package directory that owns `dir`, or `undefined` outside any package.
 *
 * @internal
 */
export const ownerOf = (dir: string): string | undefined => {
  if (fs.existsSync(path.join(dir, "package.json"))) return dir;
  const parent = path.dirname(dir);
  return parent === dir ? undefined : ownerOf(parent);
};

/**
 * Where `filename` is in the package at `owner`: its folders from the
 * package's root, then its own name. `src/` and `test/` are a package's own
 * when they are the first.
 *
 * @internal
 */
export const segmentsIn = (owner: string, filename: string): ReadonlyArray<string> =>
  path.relative(owner, filename).split(path.sep);

/**
 * The package `filename` is a test or a helper of: the one that owns it, when
 * the file is in that package's own `test/`, and `undefined` otherwise.
 *
 * @internal
 */
export const testOwnerOf = (filename: string): string | undefined => {
  const owner = ownerOf(path.dirname(filename));
  return owner !== undefined && segmentsIn(owner, filename)[0] === "test" ? owner : undefined;
};

/**
 * What a package is for, read from its `exports` and `bin`. Any kind may be
 * public or private, which `published` says.
 *
 * - `library`: others import its modules. Its `exports` open one, which is
 *   anything besides `./package.json`; an entry that is `null` opens nothing.
 * - `cli`: it is run and never imported, and ships one bundle with every
 *   dependency inside. It has a `bin`, and `exports` with no entry but
 *   `./package.json`.
 * - `app`: the rest. Nothing imports its modules, so it has no public ones.
 *
 * @internal
 */
export type PackageKind = "library" | "cli" | "app";

/**
 * What the rules read of a `package.json`: its name, whether it is published,
 * which kind it is, and the packages it lists, by whether they install with
 * it.
 *
 * @internal
 */
export interface PackageListing {
  /** The package's name, when its manifest has one. */
  readonly name: string | undefined;
  /** False for `"private": true`, which npm never publishes, so nobody installs it. */
  readonly published: boolean;
  /** Whether it is a Library, a CLI or an app. */
  readonly kind: PackageKind;
  /** Packages that install with it: `dependencies`, `peerDependencies` and `optionalDependencies`. */
  readonly shipped: ReadonlySet<string>;
  /** Packages only in `devDependencies`, which install for its own development alone. */
  readonly devOnly: ReadonlySet<string>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const kindOf = (fields: Record<string, unknown>): PackageKind => {
  // `null` is the same as left out, as it is to Node and npm.
  const { bin = null, exports = null } = fields;
  if (!isRecord(exports)) return exports === null ? "app" : "library";
  const opensModule = Object.entries(exports).some(
    ([key, to]) => key !== "./package.json" && to !== null,
  );
  if (opensModule) return "library";
  const isClosed = Object.keys(exports).every((key) => key === "./package.json");
  return bin !== null && isClosed ? "cli" : "app";
};

/** The listing a `package.json` holding `json` gives. */
const parseListing = (json: unknown): PackageListing => {
  const fields = isRecord(json) ? json : {};
  const name = fields["name"];
  const keysOf = (...names: ReadonlyArray<string>) =>
    new Set(
      names.flatMap((field) => {
        const dependencies = fields[field];
        return isRecord(dependencies) ? Object.keys(dependencies) : [];
      }),
    );
  const shipped = keysOf("dependencies", "peerDependencies", "optionalDependencies");
  return {
    name: typeof name === "string" ? name : undefined,
    published: fields["private"] !== true,
    kind: kindOf(fields),
    shipped,
    devOnly: new Set([...keysOf("devDependencies")].filter((dev) => !shipped.has(dev))),
  };
};

/** The last listing read of each package, and the version of the `package.json` it is from. */
const listings = new Map<string, { readonly version: string; readonly listing: PackageListing }>();

/**
 * The listing of the package at `dir`, read again once its `package.json` has
 * changed. `undefined` while that can't be read, such as when it is half
 * typed: a rule that needs it then reports nothing about the package.
 *
 * @internal
 */
export const listingOf = (dir: string): PackageListing | undefined => {
  const file = path.join(dir, "package.json");
  try {
    // Before the read, so a write between the two is seen the next time.
    const { mtimeMs, size } = fs.statSync(file);
    const version = `${mtimeMs}/${size}`;
    const cached = listings.get(dir);
    if (cached?.version === version) return cached.listing;
    const listing = parseListing(JSON.parse(fs.readFileSync(file, "utf8")));
    listings.set(dir, { version, listing });
    return listing;
  } catch {
    return undefined;
  }
};

const TEST = /\.(?:test|spec)\.[cm]?[jt]sx?$/;

/**
 * Whether `file` is named as a test, by either name Vitest runs. In a `src/`
 * it is no module and doesn't ship, and `no-tests-in-src` reports it.
 *
 * @internal
 */
export const isTest = (file: string): boolean => TEST.test(file);

/**
 * The package `filename` is part of the source of: the one that owns it, when
 * the file is in that package's own `src/` and no test, and `undefined`
 * otherwise.
 *
 * @internal
 */
export const srcOwnerOf = (filename: string): string | undefined => {
  const owner = ownerOf(path.dirname(filename));
  const inSrc = owner !== undefined && segmentsIn(owner, filename)[0] === "src";
  return inSrc && !isTest(filename) ? owner : undefined;
};

/**
 * Whether what `filename` imports must install with its package, the one at
 * `owner`: it is a module in the `src/` of a package npm publishes that isn't
 * a CLI. Tests, wherever they are, and config files don't ship, nor does
 * anything in a `"private": true` package.
 *
 * @internal
 */
export const importsMustInstall = (options: {
  readonly owner: string;
  readonly listing: PackageListing;
  readonly filename: string;
}): boolean =>
  options.listing.published &&
  options.listing.kind !== "cli" &&
  srcOwnerOf(options.filename) === options.owner;

/**
 * What the package at `owner` resolves `name` to: the `package.json` in its
 * `node_modules`, where pnpm links every package it lists in any field.
 *
 * - `private`: it has `"private": true`.
 * - `public`: it doesn't.
 * - `unreadable`: it is there, but can't be read for now.
 * - `unlinked`: nothing is there under that name.
 *
 * @internal
 */
export const linkOf = (options: {
  readonly owner: string;
  readonly name: string;
}): "private" | "public" | "unreadable" | "unlinked" => {
  const dir = path.join(options.owner, "node_modules", options.name);
  if (!fs.existsSync(path.join(dir, "package.json"))) return "unlinked";
  const listing = listingOf(dir);
  if (listing === undefined) return "unreadable";
  return listing.published ? "public" : "private";
};
