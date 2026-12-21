import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import type * as PackageManager from "../repo/PackageManager.ts";

/** Those a CLI may not support, so a Repo on one is told which it uses. */
const WELL_KNOWN: ReadonlyArray<Pick<PackageManager.PackageManager, "name" | "files">> = [
  { name: "pnpm", files: ["pnpm-workspace.yaml", "pnpm-lock.yaml"] },
  { name: "bun", files: ["bun.lock", "bun.lockb"] },
  { name: "yarn", files: ["yarn.lock"] },
  { name: "npm", files: ["package-lock.json"] },
];

const Declared = Schema.Struct({ name: Schema.String });
const Root = Schema.fromJsonString(
  Schema.Struct({
    packageManager: Schema.optionalKey(Schema.Unknown),
    devEngines: Schema.optionalKey(Schema.Unknown),
  }),
);
const DevEngines = Schema.Struct({
  packageManager: Schema.Union([Declared, Schema.NonEmptyArray(Declared)]),
});

/** The package manager a root `package.json` names, whichever way it does. */
const declaredIn = Effect.fnUntraced(
  function* (text: string) {
    const root = yield* Schema.decodeEffect(Root)(text);
    const engines = Schema.decodeUnknownOption(DevEngines)(root.devEngines).pipe(
      Option.map(({ packageManager }) =>
        "name" in packageManager ? packageManager.name : packageManager[0].name,
      ),
    );
    const pinned = Schema.decodeUnknownOption(Schema.String)(root.packageManager).pipe(
      Option.flatMap((value) => Option.fromUndefinedOr(value.split("@")[0])),
    );
    return Option.orElse(engines, () => pinned);
  },
  // Only a hint: whoever reads the manifest reports what is wrong with it.
  Effect.orElseSucceed(() => Option.none<string>()),
);

/**
 * The name of the package manager the Repo at `root` uses, if anything says.
 *
 * What the root `package.json` names wins, in `devEngines.packageManager` or
 * `packageManager`; otherwise the first of `supported`, then of the well-known
 * ones, with a file of its own there.
 *
 * @internal
 */
export const detectPackageManager = Effect.fn("PackageManager.detect")(function* (
  root: string,
  supported: ReadonlyArray<Pick<PackageManager.PackageManager, "name" | "files">>,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const manifest = path.join(root, "package.json");
  if (yield* fs.exists(manifest)) {
    const text = yield* fs.readFileString(manifest);
    const declared = yield* declaredIn(text);
    if (Option.isSome(declared)) {
      return declared;
    }
  }
  const found = yield* Effect.findFirst([...supported, ...WELL_KNOWN], ({ files }) =>
    Effect.map(
      Effect.forEach(files, (file) => fs.exists(path.join(root, file)), { concurrency: 1 }),
      (there) => there.includes(true),
    ),
  );
  return Option.map(found, ({ name }) => name);
});
