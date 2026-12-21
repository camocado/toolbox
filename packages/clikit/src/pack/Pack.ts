/**
 * The Vite+ Pack options a CLI builds with: one Node bundle from `src/bin.ts`
 * that holds only what the CLI's devDependencies reach, with the notices of
 * the third-party code inside it written beside the CLI's manifest.
 *
 * A CLI's Vite config imports them, and nothing else does. They are a submodule
 * so that boundary shows: the root holds what runs in a CLI, and `pack` runs
 * only while one is built. So it alone in CliKit may read the disk with
 * `node:fs`, and no CLI's bundle holds it. The options find the CLI from the
 * folder Pack runs in, the one `entry` and `outDir` resolve against, so every
 * option agrees on one package.
 *
 * @since 1.0.0
 */
import * as Fs from "node:fs";
import * as Path from "node:path";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import type { PackUserConfig, TsdownPlugin } from "vite-plus/pack";
import type * as PackageJson from "../repo/PackageJson.ts";

const TypeId = "~@camocado/clikit/pack/Pack";

/** A `package.json` the build reads that isn't a JSON object. */
class InvalidManifest extends Schema.TaggedError<InvalidManifest>(`${TypeId}/InvalidManifest`)(
  "InvalidManifest",
  {
    /** The file, absolute. */
    path: Schema.String,
    /** What is wrong with it, as the decoder reported it. */
    issue: Schema.String,
  },
) {
  readonly [TypeId] = TypeId;

  override get message() {
    return `${this.path} isn't a JSON object: ${this.issue}`;
  }
}

/** A dependency field the build reads that isn't an object of version ranges by package name. */
class InvalidDependencies extends Schema.TaggedError<InvalidDependencies>(
  `${TypeId}/InvalidDependencies`,
)("InvalidDependencies", {
  /** The file, absolute. */
  path: Schema.String,
  /** The field, such as `devDependencies`. */
  field: Schema.String,
}) {
  readonly [TypeId] = TypeId;

  override get message() {
    return `${this.path} has an invalid ${this.field} field`;
  }
}

/** Pack wrote a bundle before it resolved its config, so the CLI's folder isn't known. */
class ConfigNotResolved extends Schema.TaggedError<ConfigNotResolved>(
  `${TypeId}/ConfigNotResolved`,
)("ConfigNotResolved", {}) {
  readonly [TypeId] = TypeId;

  override get message() {
    return "Pack wrote a bundle before it resolved its config";
  }
}

/** Text, or missing when it is anything else: old packages give `license` as an object. */
const TextOrMissing = Schema.optionalKey(Schema.String).pipe(
  Schema.catchDecoding(() => Effect.succeedNone),
);

/** A dependency field as written: `dependencyNames` decodes the ones it reads, so a bad one elsewhere fails no build. */
const Undecoded = Schema.optionalKey(Schema.Unknown);

/** The fields of a `package.json` the build reads. */
const Manifest = Schema.Struct({
  name: TextOrMissing,
  version: TextOrMissing,
  license: TextOrMissing,
  dependencies: Undecoded,
  optionalDependencies: Undecoded,
  peerDependencies: Undecoded,
  devDependencies: Undecoded,
});

const decodeManifest = Schema.decodeUnknownResult(Schema.fromJsonString(Manifest));
const decodeDependencies = Schema.decodeUnknownResult(Schema.Record(Schema.String, Schema.String));

const readManifest = (path: string) =>
  Result.getOrThrowWith(decodeManifest(Fs.readFileSync(path, "utf8")), (error) =>
    InvalidManifest.make({ path, issue: error.message }),
  );

const dependencyFields: ReadonlyArray<PackageJson.DependencyField> = [
  "dependencies",
  "optionalDependencies",
  "peerDependencies",
];

/** Reads the dependency names the bundle can reach from a package manifest. */
const dependencyNames = (options: {
  readonly dir: string;
  readonly fields: ReadonlyArray<PackageJson.DependencyField>;
}) => {
  const path = Path.join(options.dir, "package.json");
  const manifest = readManifest(path);
  return options.fields.flatMap((field) =>
    manifest[field] === undefined
      ? []
      : Object.keys(
          Result.getOrThrowWith(decodeDependencies(manifest[field]), () =>
            InvalidDependencies.make({ path, field }),
          ),
        ),
  );
};

/** The folder of the package `name` as Node resolves it from `from`; none when it isn't installed. */
const installed = (options: {
  readonly name: string;
  readonly from: string;
}): string | undefined => {
  for (let dir = options.from; ; dir = Path.dirname(dir)) {
    const candidate = Path.join(dir, "node_modules", options.name);
    if (Fs.existsSync(Path.join(candidate, "package.json"))) return Fs.realpathSync(candidate);
    if (Path.dirname(dir) === dir) return undefined;
  }
};

/**
 * The names of what a CLI in `dir` may bundle: its devDependencies, and every
 * package they depend on. Anything else the bundle would hold fails the build.
 */
const bundleable = (dir: string): ReadonlyArray<string> => {
  const allowed = new Set<string>();
  const visit = (options: { readonly from: string; readonly names: ReadonlyArray<string> }) => {
    for (const name of options.names) {
      if (allowed.has(name)) continue;
      allowed.add(name);
      const found = installed({ name, from: options.from });
      if (found !== undefined) {
        visit({
          from: found,
          names: dependencyNames({ dir: found, fields: dependencyFields }),
        });
      }
    }
  };
  visit({ from: dir, names: dependencyNames({ dir, fields: ["devDependencies"] }) });
  return [...allowed];
};

/** One pattern for the allowlist so individual unused dependencies stay quiet. */
const onlyBundle = (names: ReadonlyArray<string>) =>
  names.length === 0 ? [] : [new RegExp(`^(?:${names.map(RegExp.escape).join("|")})$`)];

/** A third-party package the bundle holds code of, as its manifest and license files give it. */
interface BundledPackage {
  readonly name: string;
  readonly version: string | undefined;
  readonly license: string | undefined;
  readonly licenseTexts: ReadonlyArray<string>;
}

/** The file beside the CLI's manifest that lists the third-party code its bundle holds. */
const NOTICES = "THIRD_PARTY_NOTICES.md";

/** The name and version a package is listed under. */
const idOf = (bundled: BundledPackage) => `${bundled.name}@${bundled.version ?? "unversioned"}`;

/** The files beside a manifest that carry a package's license and its notices. */
const LICENSE_FILE = /^(?:licen[cs]e|copying|notice)(?:[.\-_]|$)/i;

/**
 * Finds the third-party package a folder is in: the nearest manifest with a
 * name at or above it, installed under `node_modules`. None for a package of
 * the Repo itself, the CLI's own included, which ship under its own license.
 */
const thirdPartyFinder = () => {
  const cache = new Map<string, BundledPackage | undefined>();
  const packageAt = (dir: string): BundledPackage | undefined => {
    if (cache.has(dir)) return cache.get(dir);
    const file = Path.join(dir, "package.json");
    const manifest = Fs.existsSync(file) ? readManifest(file) : undefined;
    const parent = Path.dirname(dir);
    const bundled =
      manifest?.name !== undefined
        ? {
            name: manifest.name,
            version: manifest.version,
            license: manifest.license,
            licenseTexts: Fs.readdirSync(dir)
              .filter((entry) => LICENSE_FILE.test(entry))
              .sort()
              .map((entry) => Fs.readFileSync(Path.join(dir, entry), "utf8").trim()),
          }
        : parent === dir
          ? undefined
          : packageAt(parent);
    cache.set(dir, bundled);
    return bundled;
  };
  return (dir: string) => {
    const real = Fs.realpathSync(dir);
    return real.split(Path.sep).includes("node_modules") ? packageAt(real) : undefined;
  };
};

/** `text` in a fence longer than any run of backticks inside it. */
const fenced = (text: string) => {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(Math.max(3, longest + 1));
  return `${fence}text\n${text}\n${fence}`;
};

/** The notices: a section for each package, by name, with its license and their text. */
const noticesFile = (packages: ReadonlyArray<BundledPackage>) =>
  [
    "# Third-party notices",
    "This CLI's bundle holds code of these packages, under these licenses.",
    ...packages.map((bundled) =>
      [
        `## ${idOf(bundled)}`,
        `License: ${bundled.license ?? "none declared"}`,
        ...bundled.licenseTexts.map(fenced),
      ].join("\n\n"),
    ),
  ].join("\n\n") + "\n";

/**
 * The plugin that holds a CLI's bundle to its devDependencies' tree, and writes
 * its notices after. Both find the CLI from Pack's `cwd`: in the config, for
 * the allowlist, which has to be set before Pack resolves its options, and
 * resolved, for the notices. Pack calls neither hook for `vp test` or `vp lint`,
 * so they never walk the dependencies.
 */
const cliPlugin = (): TsdownPlugin => {
  let dir: string | undefined;
  return {
    name: "clikit:cli",
    tsdownConfig(config) {
      const names = bundleable(Path.resolve(config.cwd ?? process.cwd()));
      config.deps = { ...config.deps, onlyBundle: onlyBundle(names), onlyImport: [] };
    },
    tsdownConfigResolved(resolved) {
      dir = resolved.cwd;
    },
    writeBundle(_options, bundle) {
      if (dir === undefined) throw ConfigNotResolved.make();
      const thirdPartyOf = thirdPartyFinder();
      const packages = new Map<string, BundledPackage>();
      for (const output of Object.values(bundle)) {
        if (output.type !== "chunk") continue;
        for (const id of output.moduleIds) {
          // Rolldown's own modules have no file.
          if (!Path.isAbsolute(id)) continue;
          const bundled = thirdPartyOf(Path.dirname(id.replace(/\?.*$/, "")));
          if (bundled === undefined) continue;
          packages.set(idOf(bundled), bundled);
        }
      }
      const sorted = [...packages.values()].sort(
        (a, b) => a.name.localeCompare(b.name) || idOf(a).localeCompare(idOf(b)),
      );
      Fs.writeFileSync(Path.join(dir, NOTICES), noticesFile(sorted));
    },
  } satisfies TsdownPlugin;
};

/**
 * The Pack options of a CLI: a CLI's Vite config gives them as its `pack`.
 *
 * **Details**
 *
 * They bundle `src/bin.ts` to `dist/bin.mjs`, ESM for Node, with its source map
 * and the legal comments of the code inside it. The build fails on anything
 * the bundle would hold from outside the CLI's devDependencies and what they
 * depend on, and on anything it would import but Node's own modules. It writes
 * `THIRD_PARTY_NOTICES.md` beside the CLI's manifest, never into `dist/`: each
 * package from `node_modules` the bundle holds code of, with its license.
 *
 * **Example** (A CLI's Vite config)
 *
 * ```ts
 * import * as Pack from "@camocado/clikit/pack/Pack"
 *
 * export default { pack: Pack.cli }
 * ```
 *
 * @category constants
 * @since 1.0.0
 */
export const cli = {
  entry: { bin: "src/bin.ts" },
  outDir: "dist",
  format: "esm",
  platform: "node",
  fixedExtension: true,
  sourcemap: true,
  // License comments stay with the code they cover.
  outputOptions: { comments: { legal: true, annotation: false, jsdoc: false } },
  dts: false,
  plugins: [cliPlugin()],
} satisfies PackUserConfig;
