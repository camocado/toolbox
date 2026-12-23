/**
 * The `camocado` plugin: this package's lint rules, under their names.
 *
 * @since 1.0.0
 */
import { definePlugin } from "vite-plus/lint/plugins";
import * as DisableReasons from "./internal/rules/disable-reasons.ts";
import * as EffectIds from "./internal/rules/effect-ids.ts";
import * as LibraryImportsByName from "./internal/rules/library-imports-by-name.ts";
import * as NamespaceImports from "./internal/rules/namespace-imports.ts";
import * as NoRelativePackageImports from "./internal/rules/no-relative-package-imports.ts";
import * as NoExtraneousDependencies from "./internal/rules/no-extraneous-dependencies.ts";
import * as NoInternalImports from "./internal/rules/no-internal-imports.ts";
import * as NoPrivateImports from "./internal/rules/no-private-imports.ts";
import * as NoRelativeSrcImports from "./internal/rules/no-relative-src-imports.ts";
import * as NoSubpathImportsInSrc from "./internal/rules/no-subpath-imports-in-src.ts";
import * as NoTestsInSrc from "./internal/rules/no-tests-in-src.ts";
import * as SinceTags from "./internal/rules/since-tags.ts";
import * as TaggedErrors from "./internal/rules/tagged-errors.ts";
import * as TestFiles from "./internal/rules/test-files.ts";
import * as TypeIdIdentity from "./internal/rules/type-id-identity.ts";

/**
 * Every rule, under its name.
 *
 * @internal
 */
export const rules = {
  "disable-reasons": DisableReasons.rule,
  "effect-ids": EffectIds.rule,
  "library-imports-by-name": LibraryImportsByName.rule,
  "namespace-imports": NamespaceImports.rule,
  "no-extraneous-dependencies": NoExtraneousDependencies.rule,
  "no-internal-imports": NoInternalImports.rule,
  "no-private-imports": NoPrivateImports.rule,
  "no-relative-package-imports": NoRelativePackageImports.rule,
  "no-relative-src-imports": NoRelativeSrcImports.rule,
  "no-subpath-imports-in-src": NoSubpathImportsInSrc.rule,
  "no-tests-in-src": NoTestsInSrc.rule,
  "since-tags": SinceTags.rule,
  "tagged-errors": TaggedErrors.rule,
  "test-files": TestFiles.rule,
  "type-id-identity": TypeIdIdentity.rule,
};

/**
 * The `camocado` plugin, with its rules under their names.
 *
 * **When to use**
 *
 * Use when a lint config loads the plugin itself. Most configs extend
 * `recommended` instead.
 *
 * @category utils
 * @since 1.0.0
 */
export default definePlugin({ meta: { name: "camocado" }, rules });
