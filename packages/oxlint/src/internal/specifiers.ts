import * as path from "node:path";
import type { ESTree } from "vite-plus/lint/plugins";
import * as Packages from "./packages.ts";

/**
 * The package a bare specifier names, such as `@camocado/clikit` for
 * `@camocado/clikit/Style`, or `lodash` for `lodash/fp` and `lodash?raw`.
 * Relative, absolute, `#` and protocol specifiers, `node:fs` included, name
 * none.
 *
 * @internal
 */
export const packageNameOf = (specifier: string): string | undefined =>
  /^(?:@[^/?]+\/[^/?]+|[^@./#?][^/:?]*)(?=[/?]|$)/.exec(specifier)?.[0];

/**
 * The `@types/` package that holds the types of the package `name`, where
 * TypeScript looks when that package has none: `@types/estree` for `estree`,
 * and `@types/babel__core` for `@babel/core`.
 *
 * @internal
 */
export const typesPackageOf = (name: string): string =>
  `@types/${name.replace(/^@/, "").replace("/", "__")}`;

/**
 * Whether a specifier is a path from the file that names it, such as `./plan.ts`.
 *
 * @internal
 */
export const isRelative = (specifier: string): boolean => /^\.\.?(?:\/|$)/.test(specifier);

/**
 * Whether a specifier leads into an `internal/` folder, such as
 * `#src/repo/internal/json`.
 *
 * @internal
 */
export const isInternal = (specifier: string): boolean => /(?:^|\/)internal\//.test(specifier);

/** How a package's tests name a module in its `src/`, by the module's path there. */
const SUBPATH = "#src/";

/**
 * Whether a specifier is `#src/<path>`.
 *
 * @internal
 */
export const isSubpath = (specifier: string): boolean => specifier.startsWith(SUBPATH);

/** A module's extension. Any other file with one is data. */
const MODULE = /\.[cm]?[jt]sx?$/;

/**
 * Where a specifier in `filename` leads in the `src/` of the package at
 * `owner`, whether it is `#src/<path>` or a relative path: the module's path
 * there, such as `repo/Plan.ts`, as the specifier writes it. `undefined` when
 * it leads anywhere else, or to a file that is no module.
 *
 * @internal
 */
export const srcModuleOf = (options: {
  readonly owner: string;
  readonly filename: string;
  readonly specifier: string;
}): string | undefined => {
  if (isSubpath(options.specifier)) return options.specifier.slice(SUBPATH.length);
  if (!isRelative(options.specifier)) return undefined;
  const target = path.resolve(path.dirname(options.filename), options.specifier);
  const [folder, ...inSrc] = Packages.segmentsIn(options.owner, target);
  if (folder !== "src") return undefined;
  const module = inSrc.length === 0 ? "index" : inSrc.join("/");
  return MODULE.test(module) || path.extname(module) === "" ? module : undefined;
};

/**
 * The `#src/<path>` that names a module of `src/`, by its path there, or
 * `undefined` when none does: `#src/*` leads only to `.ts` files.
 *
 * @internal
 */
export const subpathOf = (module: string): string | undefined => {
  const name = module.replace(/\.[jt]s$/, "");
  return MODULE.test(name) ? undefined : `${SUBPATH}${name}`;
};

/**
 * The relative path from `filename` to the module `#src/<path>` leads to, in
 * the package at `owner`.
 *
 * @internal
 */
export const relativeOf = (options: {
  readonly owner: string;
  readonly filename: string;
  readonly subpath: string;
}): string => {
  const target = path.join(options.owner, "src", `${options.subpath.slice(SUBPATH.length)}.ts`);
  const to = path.relative(path.dirname(options.filename), target).split(path.sep).join("/");
  return to.startsWith(".") ? to : `./${to}`;
};

/**
 * The statement or expression a specifier's node is in, to report in its
 * place. A next-line disable comment covers only a report that starts on that
 * line, and the specifier of an import over several lines is on its last.
 *
 * @internal
 */
export const importOf = (specifier: ESTree.Node): ESTree.Node => specifier.parent ?? specifier;

/**
 * Visitors that call `check` with every module specifier a file names as a
 * string literal: imports, re-exports, dynamic imports and `typeof import()`
 * types. `typeOnly` is true when the compiler erases the statement from what
 * it emits: `import type`, `export type`, and `typeof import()`. An inline
 * `import { type X }` is kept, as `verbatimModuleSyntax` keeps it. `onFile`
 * runs first, once per file.
 *
 * @internal
 */
export const everySpecifier = (options: {
  readonly onFile: () => void;
  readonly check: (specifier: string, node: ESTree.Node, typeOnly: boolean) => void;
}) => {
  const visit = (source: ESTree.Node | null | undefined, typeOnly: boolean) => {
    if (source?.type === "Literal" && typeof source.value === "string") {
      options.check(source.value, source, typeOnly);
    }
  };
  return {
    Program: options.onFile,
    ImportDeclaration: (node: ESTree.ImportDeclaration) =>
      visit(node.source, node.importKind === "type"),
    ExportAllDeclaration: (node: ESTree.ExportAllDeclaration) =>
      visit(node.source, node.exportKind === "type"),
    ExportNamedDeclaration: (node: ESTree.ExportNamedDeclaration) =>
      visit(node.source, node.exportKind === "type"),
    ImportExpression: (node: ESTree.ImportExpression) => visit(node.source, false),
    TSImportType: (node: ESTree.TSImportType) => visit(node.source, true),
  };
};
