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
 * The module a specifier in `filename` leads to in the `src/` of the package
 * at `owner`, as `#src/<path>`, whether the specifier is that or a relative
 * path. `undefined` when it leads anywhere else, or to a file `#src/*` can't
 * name, since that opens only `.ts` files.
 *
 * @internal
 */
export const srcSubpathOf = (options: {
  readonly owner: string;
  readonly filename: string;
  readonly specifier: string;
}): string | undefined => {
  if (options.specifier.startsWith(SUBPATH)) return options.specifier;
  if (!isRelative(options.specifier)) return undefined;
  const target = path.resolve(path.dirname(options.filename), options.specifier);
  const [folder, ...inSrc] = Packages.segmentsIn(options.owner, target);
  if (folder !== "src") return undefined;
  const module = (inSrc.length === 0 ? "index" : inSrc.join("/")).replace(/\.[jt]s$/, "");
  return path.extname(module) === "" ? `${SUBPATH}${module}` : undefined;
};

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
