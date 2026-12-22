/**
 * A Repo that installs this Repo's Public packages the way another Repo would:
 * packed with pnpm from the build `vpr build` wrote, and installed from the
 * tarballs into a throwaway Repo outside this Repo, laid out as repokit expects.
 *
 * Inside this Repo every Public package already runs its build, through
 * workspace links. Only here do they run from `node_modules`, from what their
 * `files` ship and nothing else beside them.
 *
 * The packages are packed, and `rk` installed alone, once. Each throwaway Repo
 * is set up from them by `layerRepo`, so a test that changes its Repo can build
 * one of its own while other tests run. Each lives in a temporary directory
 * that goes when the scope of the layer that made it closes.
 *
 * @since 1.0.0
 */
import { createRequire } from "node:module";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

const TypeId = "~@repo/release-check/Consumer";

/**
 * How a process run in the throwaway Repo ended.
 *
 * @category models
 * @since 1.0.0
 */
export interface Ran {
  /** The code it exited with. */
  readonly exitCode: number;
  /** Everything it printed on stdout. */
  readonly stdout: string;
  /** Everything it printed on stderr. */
  readonly stderr: string;
}

/**
 * The shape of the `Consumer` service.
 *
 * @category models
 * @since 1.0.0
 */
export interface Service {
  /** The throwaway Repo's root. */
  readonly root: string;
  /** The names of the Public packages it installed. */
  readonly packages: ReadonlyArray<string>;
  /**
   * Where `rk` is installed from its tarball alone, outside the throwaway
   * Repo: nothing installs beside it, so its bundle can't lean on a package
   * the Repo has.
   */
  readonly rkAlone: string;
  /** Run `rk`, as installed alone, in the throwaway Repo, as a separate process. */
  readonly rk: (args: ReadonlyArray<string>) => Effect.Effect<Ran, StepFailed>;
  /**
   * Run `node` in the throwaway Repo, as a separate process: a script there
   * imports the Public packages as a CLI built on them does, with `effect`
   * and `@effect/platform-node` beside them.
   */
  readonly node: (args: ReadonlyArray<string>) => Effect.Effect<Ran, StepFailed>;
  /** Run the throwaway Repo's own `vp` in it, as a separate process. */
  readonly vp: (args: ReadonlyArray<string>) => Effect.Effect<Ran, StepFailed>;
}

/**
 * The throwaway Repo, with the Public packages installed.
 *
 * **Example** (Running the installed `rk`)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as Consumer from "@repo/release-check/Consumer"
 *
 * const help = Effect.gen(function* () {
 *   const consumer = yield* Consumer.Consumer
 *   const ran = yield* consumer.rk(["--help"])
 *   return ran.exitCode === 0
 * })
 * ```
 *
 * @category services
 * @since 1.0.0
 */
export class Consumer extends Context.Service<Consumer, Service>()(
  "@repo/release-check/Consumer",
) {}

/**
 * A step of setting up the consumer that couldn't run or exited non-zero.
 *
 * @category errors
 * @since 1.0.0
 */
export class StepFailed extends Schema.TaggedError<StepFailed>(`${TypeId}/StepFailed`)(
  "StepFailed",
  {
    /** The command line of the step, as typed. */
    step: Schema.String,
    /** The code it exited with, or none when it couldn't run. */
    exitCode: Schema.optional(Schema.Int),
    /** What it printed, or why it couldn't run. */
    output: Schema.String,
  },
) {
  readonly [TypeId] = TypeId;

  override get message() {
    const how = this.exitCode === undefined ? "couldn't run" : `exited ${this.exitCode}`;
    return `${this.step} ${how}\n${this.output}`;
  }
}

/** The settings the throwaway Repo is set up with, as `rk init` takes them. */
const SETTINGS = ["--private-scope", "@acme", "--public-scope", "@acme-public"];

/**
 * The tools the throwaway Repo lists, as a Repo rk works in does: the
 * compiler, for `rk init` to find, and Vite+, which runs and caches the
 * scripts rk writes.
 */
const TOOL_PACKAGES = ["tsrs", "@effect/tsgo", "vite-plus"];

/** The package `vp` is installed from. */
const VITE_PLUS = "vite-plus";

const Manifest = Schema.Struct({
  name: Schema.String,
  version: Schema.String,
  private: Schema.optional(Schema.Boolean),
  /** Each bin's script, or, as one path, the script of the one bin named after the package. */
  bin: Schema.optional(Schema.Union([Schema.String, Schema.Record(Schema.String, Schema.String)])),
});
const decodeManifest = Schema.decodeUnknownEffect(Schema.fromJsonString(Manifest));

interface Public {
  readonly name: string;
  readonly dir: string;
}

const collect = (stream: Stream.Stream<Uint8Array, PlatformError.PlatformError>) =>
  stream.pipe(Stream.decodeText(), Stream.mkString);

const labelOf = (command: ChildProcess.StandardCommand) =>
  [command.command, ...command.args.map(String)].join(" ");

/** Run a command to its end, collecting its output whatever its exit code. */
const ran = Effect.fnUntraced(function* (command: ChildProcess.StandardCommand) {
  return yield* Effect.scoped(
    Effect.gen(function* () {
      // A command is an effect: yielding it spawns the process.
      const handle = yield* command;
      const [stdout, stderr, exitCode] = yield* Effect.all(
        [collect(handle.stdout), collect(handle.stderr), handle.exitCode],
        { concurrency: 3 },
      );
      return { exitCode, stdout, stderr } satisfies Ran;
    }),
  ).pipe(
    Effect.mapError((cause) => StepFailed.make({ step: labelOf(command), output: String(cause) })),
  );
});

/**
 * A temporary directory, removed when the scope closes, by its real path. On
 * Windows the temp folder can be an 8.3 short name, such as `RUNNER~1`, where
 * CliKit's root and Node's module paths are the long one: a Repo under the short
 * name loads some modules twice, once by each.
 */
const tempDirectory = Effect.fnUntraced(function* (prefix: string) {
  const fs = yield* FileSystem.FileSystem;
  const dir = yield* fs.makeTempDirectoryScoped({ prefix });
  return yield* fs.realPath(dir);
});

/**
 * Run one setup step, failing with its output when it exits non-zero.
 *
 * @category running
 * @since 1.0.0
 */
export const run = Effect.fnUntraced(function* (command: ChildProcess.StandardCommand) {
  const result = yield* ran(command);
  if (result.exitCode !== 0) {
    return yield* StepFailed.make({
      step: labelOf(command),
      exitCode: result.exitCode,
      output: `${result.stdout}${result.stderr}`,
    });
  }
  return result;
});

const publicPackages = Effect.fnUntraced(function* (root: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const packagesDir = path.join(root, "packages");
  const found: Array<Public> = [];
  for (const entry of (yield* fs.readDirectory(packagesDir)).toSorted()) {
    const dir = path.join(packagesDir, entry);
    const file = path.join(dir, "package.json");
    if (!(yield* fs.exists(file))) {
      continue;
    }
    const text = yield* fs.readFileString(file);
    const manifest = yield* decodeManifest(text);
    if (manifest.private !== true) {
      found.push({ name: manifest.name, dir });
    }
  }
  return found;
});

/**
 * Pack each package with pnpm, which rewrites `workspace:` ranges, from the
 * build already in its `dist/`. Building here would rewrite `dist/` while
 * this Repo's other tests import from it, so a package with no build fails,
 * saying to build first.
 */
const pack = Effect.fnUntraced(function* (packages: ReadonlyArray<Public>) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  for (const pkg of packages) {
    if (!(yield* fs.exists(path.join(pkg.dir, "dist")))) {
      return yield* StepFailed.make({
        step: `pack ${pkg.name}`,
        output: "it isn't built: run vpr build, or vpr test, which builds first",
      });
    }
  }
  const packs = yield* tempDirectory("release-check-packs-");
  const tarballs = new Map<string, string>();
  for (const [index, pkg] of packages.entries()) {
    // One directory per package, so its tarball is the only file there.
    const destination = path.join(packs, String(index));
    yield* fs.makeDirectory(destination);
    yield* run(
      ChildProcess.make("pnpm", ["pack", "--pack-destination", destination], { cwd: pkg.dir }),
    );
    const [tarball] = yield* fs.readDirectory(destination);
    if (tarball === undefined) {
      return yield* StepFailed.make({ step: `pnpm pack in ${pkg.dir}`, output: "no tarball" });
    }
    tarballs.set(pkg.name, path.join(destination, tarball));
  }
  return tarballs;
});

/**
 * The files of a Repo in the layout repokit expects: `packages/*`, this Repo's
 * own `tsconfig.base.json`, and the `effect`, `peers` and `tooling` catalogs. The settings
 * are left to the packed `rk init`, which finds the compiler in the root's
 * devDependencies: `tsrs` and `@effect/tsgo`, beside `vite-plus`, each at the
 * version this Repo has installed. Its Vite config caches each script, as
 * this Repo's does. Each Public package is a dependency, and an
 * override, by its tarball, so one depending on another resolves to the
 * tarball too, not to npm. `effect` and `@effect/platform-node` are
 * dependencies too, as they are of a CLI built on the Public packages.
 */
const layoutFiles = (options: {
  readonly tarballs: ReadonlyMap<string, string>;
  readonly effectVersion: string;
  readonly nodeTypesVersion: string;
  /** The version of Vite+'s core, which stands in for Vite. */
  readonly viteVersion: string;
  /** The text of the `tsconfig.base.json` every package extends. */
  readonly tsconfigBase: string;
  /** The tools' packages, by name, each at its version here. */
  readonly tools: Readonly<Record<string, string>>;
}): Record<string, string> => {
  const byTarball = Object.fromEntries(
    [...options.tarballs].map(([name, file]) => [name, `file:${file}`]),
  );
  // JSON is YAML, so every value is written as JSON.
  const yaml = (value: unknown) => JSON.stringify(value);
  return {
    "package.json": `${JSON.stringify(
      {
        name: "consumer",
        version: "0.0.0",
        private: true,
        type: "module",
        devDependencies: {
          ...byTarball,
          effect: "catalog:effect",
          "@effect/platform-node": "catalog:effect",
          ...options.tools,
        },
      },
      null,
      2,
    )}\n`,
    "pnpm-workspace.yaml": [
      "packages:",
      `  - ${yaml("packages/*")}`,
      "catalogs:",
      "  effect:",
      `    effect: ${yaml(options.effectVersion)}`,
      `    "@effect/vitest": ${yaml(options.effectVersion)}`,
      `    "@effect/platform-node": ${yaml(options.effectVersion)}`,
      "  peers:",
      `    effect: ${yaml(`~${options.effectVersion}`)}`,
      "  tooling:",
      `    "@types/node": ${yaml(options.nodeTypesVersion)}`,
      // As a Repo on Vite+ has it: without it, @effect/vitest gets a vitest of its own,
      // apart from the one `vp test` runs.
      `overrides: ${yaml({ ...byTarball, "vite@*": `npm:@voidzero-dev/vite-plus-core@${options.viteVersion}` })}`,
      "",
    ].join("\n"),
    "tsconfig.base.json": options.tsconfigBase,
    "vite.config.ts": "export default { run: { cache: true } };\n",
    "packages/.gitkeep": "",
  };
};

/** The package `rk` is installed from. */
const REPOKIT = "@camocado/repokit";

/**
 * Installs the tarball of `name` alone into an empty folder of its own, as
 * anyone installs a CLI, and gives the folder.
 */
const installAlone = Effect.fnUntraced(function* (options: {
  readonly tarballs: ReadonlyMap<string, string>;
  readonly name: string;
}) {
  const { tarballs, name } = options;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const tarball = tarballs.get(name);
  if (tarball === undefined) {
    return yield* StepFailed.make({ step: `pack ${name}`, output: "no tarball" });
  }
  const dir = yield* tempDirectory("release-check-alone-");
  yield* fs.writeFileString(
    path.join(dir, "package.json"),
    `${JSON.stringify({ name: "alone", private: true, dependencies: { [name]: `file:${tarball}` } }, null, 2)}\n`,
  );
  yield* run(ChildProcess.make("pnpm", ["install", "--prefer-offline"], { cwd: dir }));
  return dir;
});

/**
 * The script a package installed in `dir` runs as `bin`, by its manifest. It is
 * run with `node`, as the shim in `node_modules/.bin` does: on Windows that shim
 * is a `.cmd` file, which a process can't be started from without a shell.
 */
const binScript = Effect.fnUntraced(function* (options: {
  readonly dir: string;
  readonly name: string;
  readonly bin: string;
}) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const installed = path.join(options.dir, "node_modules", options.name);
  const text = yield* fs.readFileString(path.join(installed, "package.json"));
  const { name, bin } = yield* decodeManifest(text);
  const script =
    typeof bin === "string"
      ? // A bin given as one path is named after the package, without its scope.
        name.replace(/^@[^/]+\//, "") === options.bin
        ? bin
        : undefined
      : bin?.[options.bin];
  if (script === undefined) {
    return yield* StepFailed.make({
      step: `find ${options.bin} in ${options.name}`,
      output: `its package.json has no bin named ${options.bin}`,
    });
  }
  return path.join(installed, script);
});

/**
 * This Repo's root: this module is at `packages/release-check/src`.
 *
 * @category getters
 * @since 1.0.0
 */
export const repoRoot = (path: Path.Path) => path.resolve(import.meta.dirname, "../../..");

/**
 * What every throwaway Repo is set up from: the Public packages, packed once,
 * and `rk` installed alone.
 *
 * @category services
 * @since 1.0.0
 */
export class Packed extends Context.Service<
  Packed,
  {
    /** The names of the Public packages. */
    readonly packages: ReadonlyArray<string>;
    /** Where `rk` is installed alone, as `Service.rkAlone` gives it. */
    readonly rkAlone: string;
    /** The files a throwaway Repo is laid out with, by path from its root. */
    readonly layout: Readonly<Record<string, string>>;
  }
>()("@repo/release-check/Consumer/Packed") {}

/**
 * Packs the Public packages as built, installs `rk` alone from its tarball,
 * and writes out the layout of a throwaway Repo that installs them.
 */
const makePacked = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = repoRoot(path);

  const packages = yield* publicPackages(root);
  const tarballs = yield* pack(packages);

  // The throwaway Repo's catalog pins the effect this Repo runs on.
  const effectManifest = createRequire(import.meta.url).resolve("effect/package.json");
  const effectText = yield* fs.readFileString(effectManifest);
  const { version: effectVersion } = yield* decodeManifest(effectText);

  // The tools at the versions this Repo installed, which the store already holds.
  const installedVersion = (name: string) =>
    fs.readFileString(path.join(root, "node_modules", name, "package.json")).pipe(
      Effect.flatMap(decodeManifest),
      Effect.map((manifest) => manifest.version),
    );
  const versions = yield* Effect.forEach(
    TOOL_PACKAGES,
    (name) => Effect.map(installedVersion(name), (version) => [name, version] as const),
    { concurrency: 1 },
  );

  const layout = layoutFiles({
    tarballs,
    effectVersion,
    nodeTypesVersion: yield* installedVersion("@types/node"),
    viteVersion: yield* installedVersion("vite"),
    tsconfigBase: yield* fs.readFileString(path.join(root, "tsconfig.base.json")),
    tools: Object.fromEntries(versions),
  });
  const rkAlone = yield* installAlone({ tarballs, name: REPOKIT });
  return Packed.of({ packages: packages.map((pkg) => pkg.name), rkAlone, layout });
});

/**
 * Sets up a throwaway Repo from the `Packed`: lays it out, installs the
 * Public packages from their tarballs, and sets it up with the `rk init`
 * installed alone.
 *
 * @category constructors
 * @since 1.0.0
 */
export const makeRepo = Effect.gen(function* () {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const { packages, rkAlone, layout } = yield* Packed;

  const consumer = yield* tempDirectory("release-check-repo-");
  for (const [file, contents] of Object.entries(layout)) {
    const full = path.join(consumer, file);
    yield* fs.makeDirectory(path.dirname(full), { recursive: true });
    yield* fs.writeFileString(full, contents);
  }
  yield* run(ChildProcess.make("pnpm", ["install", "--prefer-offline"], { cwd: consumer }));

  const rkScript = yield* binScript({ dir: rkAlone, name: REPOKIT, bin: "rk" });
  const vpScript = yield* binScript({ dir: consumer, name: VITE_PLUS, bin: "vp" });
  yield* run(
    ChildProcess.make("node", [rkScript, "init", ...SETTINGS, "--no-input"], { cwd: consumer }),
  );
  const inConsumer = (command: ChildProcess.StandardCommand) =>
    ran(command).pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner));
  return Consumer.of({
    root: consumer,
    packages,
    rkAlone,
    rk: Effect.fn("Consumer.rk")(function* (args: ReadonlyArray<string>) {
      return yield* inConsumer(ChildProcess.make("node", [rkScript, ...args], { cwd: consumer }));
    }),
    node: Effect.fn("Consumer.node")(function* (args: ReadonlyArray<string>) {
      return yield* inConsumer(ChildProcess.make("node", args, { cwd: consumer }));
    }),
    vp: Effect.fn("Consumer.vp")(function* (args: ReadonlyArray<string>) {
      return yield* inConsumer(ChildProcess.make("node", [vpScript, ...args], { cwd: consumer }));
    }),
  });
});

/**
 * A throwaway Repo of its own, from the `Packed` already built, removed when
 * the layer's scope closes. Provide it with `{ local: true }`, so an enclosing
 * Repo isn't reused.
 *
 * @category layers
 * @since 1.0.0
 */
export const layerRepo = Layer.effect(Consumer, makeRepo);

/**
 * The packages packed once, and one throwaway Repo set up from them, with the
 * `Packed`, so a test can set up a `layerRepo` of its own.
 *
 * @category layers
 * @since 1.0.0
 */
export const layer = layerRepo.pipe(Layer.provideMerge(Layer.effect(Packed, makePacked)));
