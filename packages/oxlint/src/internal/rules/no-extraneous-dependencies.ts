/**
 * The `no-extraneous-dependencies` rule: a file imports only packages its
 * package's `package.json` lists, and what a published package's `src/`
 * imports must install with it, unless the package is a CLI.
 *
 * REMOVE when oxlint ships `import/no-extraneous-dependencies`: turn that on
 * in `recommended` instead, and delete this module and its test. Oxlint had no
 * such rule as of 1.98.0: oxc-project/oxc#26442 adds it, and is open.
 *
 * Node resolves an import by walking up through every parent `node_modules`,
 * so whatever the Repo's root lists resolves from every package, listed or
 * not, and neither Node nor TypeScript reports it. It breaks once the package
 * is installed elsewhere. This follows eslint-plugin-import's rule of the same
 * name, with its defaults:
 *
 * - Every package a file imports is in its package's `package.json`, in any
 *   field. A file in no package, the package itself, and Node's built-ins are
 *   left alone.
 * - An import of types alone may be listed by its `@types/` package instead,
 *   `@types/estree` for `estree`. That package has no code, so any other import
 *   needs the package itself.
 * - In a published package's `src/`, a package only in `devDependencies` may
 *   be imported for its types alone: `import type`, `export type` or
 *   `typeof import()`, which the compiler erases. Whoever installs the
 *   package gets its `dependencies` and `peerDependencies`, never its
 *   `devDependencies`. Tests and config files outside `src/` may import it as
 *   they like, and so may a package with `"private": true`, such as a Vite
 *   app, and a CLI: nobody installs the first, and what each ships is its
 *   bundle, with every dependency inside.
 * - A private package in the `src/` of a public package that isn't a CLI is
 *   left to `no-private-imports`, once `pnpm install` has linked it, whose
 *   advice fits it: moving it to `dependencies` would only trade this report
 *   for that one.
 */
import { builtinModules } from "node:module";
import * as path from "node:path";
import { defineRule } from "vite-plus/lint/plugins";
import * as Packages from "../packages.ts";
import * as Specifiers from "../specifiers.ts";

const builtins = new Set(builtinModules);

/**
 * The rule, for a plugin's `rules`.
 *
 * @internal
 */
export const rule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "A file imports only packages its package.json lists, and the src/ of a published package that isn't a CLI only those that install with the package.",
    },
    messages: {
      unlisted:
        "'{{specifier}}' is not in this package's package.json, the nearest one above this file: add {{name}} to it, or don't import it. It goes in devDependencies when only tests, config or a CLI's bundle use it; otherwise in peerDependencies when a Library's consumers bring it, such as effect, or else in dependencies.",
      devOnly:
        "'{{specifier}}' is only in devDependencies, which don't install with this package: move {{name}} to peerDependencies when a Library's consumers bring it, such as effect, or else to dependencies. When only its types are used, `import type` is enough.",
    },
  },
  createOnce(context) {
    let owner: string | undefined;
    let listing: Packages.PackageListing | undefined;
    let devTypesOnly = false;
    return Specifiers.everySpecifier({
      onFile: () => {
        owner = Packages.ownerOf(path.dirname(context.filename));
        listing = owner === undefined ? undefined : Packages.listingOf(owner);
        devTypesOnly =
          owner !== undefined &&
          listing !== undefined &&
          Packages.importsMustInstall({ owner, listing, filename: context.filename });
      },
      check: (specifier, node, typeOnly) => {
        const name = Specifiers.packageNameOf(specifier);
        if (name === undefined || owner === undefined || listing === undefined) return;
        if (name === listing.name || builtins.has(name) || listing.shipped.has(name)) return;
        if (!listing.devOnly.has(name)) {
          const types = Specifiers.typesPackageOf(name);
          if (typeOnly && (listing.shipped.has(types) || listing.devOnly.has(types))) return;
          context.report({ node, messageId: "unlisted", data: { specifier, name } });
        } else if (devTypesOnly && !typeOnly) {
          const link = Packages.linkOf({ owner, name });
          if (link === "private" || link === "unreadable") return;
          context.report({ node, messageId: "devOnly", data: { specifier, name } });
        }
      },
    });
  },
});
