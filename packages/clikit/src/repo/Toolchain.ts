/**
 * Finding the tools a Repo uses from the Repo itself: its `PackageManager` and
 * its `Formatter`.
 *
 * @since 1.0.0
 */
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as CliError from "effect/cli/CliError";
import * as CliKit from "../CliKit.ts";
import { detectPackageManager } from "./internal/packageManagerDetection.ts";
import * as Formatter from "./Formatter.ts";
import type * as PackageManager from "./PackageManager.ts";

const TypeId = "~@camocado/clikit/repo/Toolchain";

/**
 * The Repo uses a package manager the CLI doesn't support, or none was found.
 *
 * @category errors
 * @since 1.0.0
 */
export class UnsupportedPackageManager extends Schema.TaggedError<UnsupportedPackageManager>(
  `${TypeId}/UnsupportedPackageManager`,
)("UnsupportedPackageManager", {
  /** The Repo's root. */
  root: Schema.String,
  /** The one found, if any. */
  found: Schema.optionalKey(Schema.String),
  /** Those the CLI supports. */
  supported: Schema.Array(Schema.String),
}) {
  readonly [TypeId] = TypeId;

  override get message() {
    const supported = `supported: ${this.supported.join(", ")}`;
    return this.found === undefined
      ? `Could not tell which package manager ${this.root} uses; ${supported}`
      : `${this.root} uses ${this.found}, which isn't supported yet; ${supported}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * The tools a CLI supports.
 *
 * @category models
 * @since 1.0.0
 */
export interface Options {
  /** The package managers it supports. */
  readonly packageManagers: ReadonlyArray<PackageManager.Definition>;
  /** The formatters it supports; the first the Repo uses is the one. */
  readonly formatters?: ReadonlyArray<Formatter.Definition>;
}

/** The formatter of a Repo that uses none the CLI supports. */
const noFormatter = Layer.succeed(Formatter.Formatter, {
  name: Option.none(),
  format: () => Effect.void,
});

const find = Effect.fnUntraced(function* (options: Options) {
  const root = yield* CliKit.Root;
  const found = yield* detectPackageManager(root, options.packageManagers);
  const packageManager = options.packageManagers.find(({ name }) => Option.contains(found, name));
  if (packageManager === undefined) {
    return yield* UnsupportedPackageManager.make({
      root,
      ...(Option.isNone(found) ? {} : { found: found.value }),
      supported: options.packageManagers.map(({ name }) => name),
    });
  }
  const formatter = yield* Effect.findFirst(options.formatters ?? [], ({ detect }) => detect);
  return Layer.merge(
    packageManager.layer,
    Option.match(formatter, { onNone: () => noFormatter, onSome: ({ layer }) => layer }),
    // Each is one value for every Repo, and Effect builds a layer once for all it is given to:
    // without `fresh`, a Repo inside a program that has another would get that one's tools.
  ).pipe(Layer.fresh);
});

/**
 * The `PackageManager` and the `Formatter` the Repo at CliKit's `Root` uses, of
 * those in `options`.
 *
 * **Details**
 *
 * Fails with `UnsupportedPackageManager`, naming the one found, when the Repo
 * uses one that isn't in `options`. A Repo that uses none of the formatters
 * still gets a `Formatter`, which has no name and formats nothing.
 *
 * **Example** (A CLI for Repos on pnpm and Vite+)
 *
 * ```ts
 * import * as Toolchain from "@camocado/clikit/repo/Toolchain"
 * import * as VitePlus from "@camocado/clikit/repo/VitePlus"
 *
 * const tools = Toolchain.layer({
 *   packageManagers: [VitePlus.pnpm],
 *   formatters: [VitePlus.formatter]
 * })
 * ```
 *
 * @category layers
 * @since 1.0.0
 */
export const layer = (options: Options) => Layer.unwrap(find(options));
