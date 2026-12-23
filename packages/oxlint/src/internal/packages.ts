/**
 * Which package a file belongs to, and what that package's `package.json`
 * says. A package is the nearest directory with a `package.json`, so a
 * package nested in another, such as a Starter, is its own. Both are read
 * once per directory for the whole lint run.
 */
import * as fs from "node:fs";
import * as path from "node:path";

const owners = new Map<string, string | undefined>();

/**
 * The package directory that owns `dir`, or `undefined` outside any package.
 *
 * @internal
 */
export const ownerOf = (dir: string): string | undefined => {
  if (owners.has(dir)) return owners.get(dir);
  const parent = path.dirname(dir);
  const owner = fs.existsSync(path.join(dir, "package.json"))
    ? dir
    : parent === dir
      ? undefined
      : ownerOf(parent);
  owners.set(dir, owner);
  return owner;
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
 *   dependency inside. It has a `bin`, and `./package.json` is the only entry
 *   in its `exports`.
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
  const { bin, exports } = fields;
  if (!isRecord(exports)) return exports === undefined ? "app" : "library";
  const opensModule = Object.entries(exports).some(
    ([key, to]) => key !== "./package.json" && to !== null,
  );
  if (opensModule) return "library";
  return bin !== undefined && Object.keys(exports).join() === "./package.json" ? "cli" : "app";
};

const listings = new Map<string, PackageListing>();

/**
 * The listing of the package at `dir`, which must hold a `package.json`.
 *
 * @internal
 */
export const listingOf = (dir: string): PackageListing => {
  const cached = listings.get(dir);
  if (cached !== undefined) return cached;
  const json: unknown = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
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
  const listing: PackageListing = {
    name: typeof name === "string" ? name : undefined,
    published: fields["private"] !== true,
    kind: kindOf(fields),
    shipped,
    devOnly: new Set([...keysOf("devDependencies")].filter((dev) => !shipped.has(dev))),
  };
  listings.set(dir, listing);
  return listing;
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
 * Whether the package at `owner` resolves `name` to a private package: the
 * `package.json` in its `node_modules`, where pnpm links every package it
 * lists in any field, has `"private": true`. False when nothing is linked
 * under that name.
 *
 * @internal
 */
export const linksPrivate = (options: {
  readonly owner: string;
  readonly name: string;
}): boolean => {
  const dir = path.join(options.owner, "node_modules", options.name);
  return fs.existsSync(path.join(dir, "package.json")) && !listingOf(dir).published;
};
