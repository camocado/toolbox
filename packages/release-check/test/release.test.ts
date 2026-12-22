import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, layer, vi } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as String from "effect/String";
import * as ChildProcess from "effect/process/ChildProcess";
import * as Consumer from "@repo/release-check/Consumer";

/**
 * The release check: the Public packages, as `vpr build` built them, packed
 * with pnpm and installed from their tarballs into a throwaway Repo outside
 * this Repo, then run there the way another Repo runs them, from
 * `node_modules`. The only tests that see what a consumer sees. The packages
 * are packed once, and the tests run at once: a test that only reads shares
 * one throwaway Repo, and a test that changes a Repo sets up its own, with
 * `ownRepo`. The toolbox skill is no part of them: it is installed from this
 * Repo, with the skills CLI.
 */

const consumer = Consumer.layer.pipe(Layer.provideMerge(NodeServices.layer));

/**
 * Runs a test in a throwaway Repo of its own, so it can change it while others
 * run. Every test that writes into its Repo, or installs or fixes there, needs
 * it: the shared Repo is read by tests running at the same time.
 */
const ownRepo = <A, E, R>(self: Effect.Effect<A, E, R>) =>
  Effect.provide(self, Consumer.layerRepo, { local: true });

/** The CLI among the Public packages; the others are Libraries. */
const REPOKIT = "@camocado/repokit";

// Each test runs real processes, such as an install or a build, which can pass the 5-second default on CI.
vi.setConfig({ testTimeout: 60_000 });

/**
 * On Windows the tests run one at a time. Each `pnpm install` of a throwaway
 * Repo takes 5 to 11 seconds there, against well under one on Linux, so twenty
 * at once on a CI runner pass the timeout; one at a time, the slowest test
 * takes about 15.
 */
const CONCURRENT = process.platform !== "win32";

/** Every file under `dir`, relative to it. */
const filesUnder = Effect.fnUntraced(function* (dir: string) {
  const fs = yield* FileSystem.FileSystem;
  return yield* fs.readDirectory(dir, { recursive: true });
});

/** Whether an installed package has a file or folder at `path`, from its own folder. */
const installedHas = Effect.fnUntraced(function* (options: {
  readonly name: string;
  readonly path: string;
}) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const { root } = yield* Consumer.Consumer;
  return yield* fs.exists(path.join(root, "node_modules", options.name, options.path));
});

/**
 * Writes a router for the Usage docs of the public package in `dir`, which
 * `pkg check` asks of it and no fix writes.
 */
const writeUsageDocs = Effect.fnUntraced(function* (dir: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* fs.makeDirectory(path.join(dir, "ai-docs"), { recursive: true });
  yield* fs.writeFileString(path.join(dir, "ai-docs/+router.md"), "# Usage docs\n");
});

/**
 * Writes a public CLI, `@acme-public/<name>`, into the consumer's `packages/`,
 * running `EDIT_CONFIG` from `src/bin.ts`. Gives its folder.
 */
const writeCli = Effect.fnUntraced(function* (options: {
  readonly name: string;
  readonly devDependencies: Readonly<Record<string, string>>;
}) {
  const { name, devDependencies } = options;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const { root } = yield* Consumer.Consumer;
  const dir = path.join(root, "packages", name);
  yield* fs.makeDirectory(path.join(dir, "src"), { recursive: true });
  yield* fs.writeFileString(
    path.join(dir, "package.json"),
    JSON.stringify({
      name: `@acme-public/${name}`,
      version: "0.0.0",
      type: "module",
      bin: { [name]: "./src/bin.ts" },
      exports: { "./package.json": "./package.json" },
      devDependencies,
    }),
  );
  yield* fs.writeFileString(path.join(dir, "src/bin.ts"), EDIT_CONFIG);
  yield* writeUsageDocs(dir);
  return dir;
});

/** Writes the package `name`, with `files`, into the `node_modules` of the CLI at `dir`. */
const installInto = Effect.fnUntraced(function* (options: {
  readonly dir: string;
  readonly name: string;
  readonly files: Readonly<Record<string, string>>;
}) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const installed = path.join(options.dir, "node_modules", options.name);
  yield* fs.makeDirectory(installed, { recursive: true });
  for (const [file, text] of Object.entries(options.files)) {
    yield* fs.writeFileString(path.join(installed, file), text);
  }
});

/** Builds the CLI `writeCli` wrote as `name`, as `vpr build` would. */
const buildCli = Effect.fnUntraced(function* (name: string) {
  const { vp } = yield* Consumer.Consumer;
  return yield* vp(["run", "--filter", `@acme-public/${name}`, "build"]);
});

/** Runs `vp` in the consumer, whose output says what went wrong when it fails. */
const succeeds = Effect.fnUntraced(function* (args: ReadonlyArray<string>) {
  const { vp } = yield* Consumer.Consumer;
  const ran = yield* vp(args);
  expect(ran, ran.stdout + ran.stderr).toMatchObject({ exitCode: 0 });
  return ran;
});

/** `null` for an error with no code, such as a `SyntaxError`. */
const Codes = Schema.String.pipe(Schema.NullOr, Schema.Array, Schema.fromJsonString);

/** What importing each of `specifiers` in the consumer gives: `imported`, or the error's code. */
const importing = Effect.fnUntraced(function* (specifiers: ReadonlyArray<string>) {
  const { node } = yield* Consumer.Consumer;
  const result = yield* node([
    "--input-type=module",
    "-e",
    [
      `const specifiers = ${JSON.stringify(specifiers)};`,
      "const codes = await Promise.all(",
      "  specifiers.map((specifier) => import(specifier).then(() => 'imported', (error) => error.code)),",
      ");",
      "console.log(JSON.stringify(codes));",
    ].join("\n"),
  ]);
  expect(result).toMatchObject({ exitCode: 0, stderr: "" });
  return yield* Schema.decodeEffect(Codes)(result.stdout);
});

/**
 * Runs `rk pkg add` for `packages/<folder>`, named `name`, without installing.
 */
const addPackage = Effect.fnUntraced(function* (options: {
  readonly folder: string;
  readonly kind: string;
  readonly name: string;
  readonly visibility: string;
}) {
  const { folder, kind, name, visibility } = options;
  const { rk } = yield* Consumer.Consumer;
  const added = yield* rk([
    ...["pkg", "add", folder, "--kind", kind, "--visibility", visibility],
    // A CLI in the root's devDependencies, so it runs by name.
    ...(kind === "cli" ? ["--link"] : []),
    ...["--no-install", "--no-input", "--json"],
  ]);
  expect(added, added.stderr).toMatchObject({ exitCode: 0 });
  expect(JSON.parse(added.stdout)).toMatchObject({ packageName: name, kind });
});

/**
 * Type-checks `files` as a consumer's own check does, from a tsconfig in
 * `<folder>` under the consumer's root, with every declaration checked.
 */
const typechecks = Effect.fnUntraced(function* (options: {
  readonly folder: string;
  readonly files: ReadonlyArray<string>;
}) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const { root, vp } = yield* Consumer.Consumer;
  const dir = path.join(root, options.folder);
  yield* fs.makeDirectory(dir, { recursive: true });
  const tsconfig = path.join(dir, "tsconfig.json");
  yield* fs.writeFileString(
    tsconfig,
    JSON.stringify({
      compilerOptions: {
        module: "nodenext",
        target: "es2025",
        strict: true,
        noEmit: true,
        skipLibCheck: false,
        types: [],
      },
      files: options.files,
    }),
  );
  const checked = yield* vp(["exec", "tsrs", "-p", tsconfig]);
  expect(`${checked.stdout}${checked.stderr}`.replaceAll(root, "")).toBe("");
  expect(checked.exitCode).toBe(0);
});

/**
 * A path into `node_modules` in a skill's text, such as
 * `node_modules/effect/AGENTS.md`, up to the end of its code span or word.
 */
const NODE_MODULES_PATH = /node_modules\/[^\s`'")\]]*[^\s`'")\].,:;]/g;

/**
 * The targets of the Markdown links in `text` that lead to a file, not a page
 * on the web or a heading: those in code are left out, since they are no link.
 */
const relativeLinks = (text: string) =>
  [...text.replaceAll(/```[\s\S]*?```|`[^`\n]*`/g, "").matchAll(/\]\(([^)\s]+)\)/g)]
    .map((match) => (match[1] ?? "").split("#")[0] ?? "")
    .filter((link) => link !== "" && !/^[a-z]+:/i.test(link));

/** The heading in clikit's README whose first TypeScript block is the whole example CLI. */
const README_EXAMPLE_HEADING = "## A small CLI";

/**
 * Writes the example CLI in clikit's installed README to `todo.ts` in the
 * consumer's root, as a reader copies it, and gives its path.
 */
const writeReadmeExample = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const { root } = yield* Consumer.Consumer;
  const readme = yield* fs.readFileString(
    path.join(root, "node_modules/@camocado/clikit/README.md"),
  );
  const section = readme.split(README_EXAMPLE_HEADING)[1] ?? "";
  const example = /```ts\n([\s\S]*?)```/.exec(section)?.[1];
  expect(example, `a ts block under ${README_EXAMPLE_HEADING}`).toBeDefined();
  const file = path.join(root, "todo.ts");
  yield* fs.writeFileString(file, example ?? "");
  return file;
});

/** Typechecks `packages/<folder>` and runs its tests. */
const typechecksAndPasses = Effect.fnUntraced(function* (folder: string) {
  const path = yield* Path.Path;
  const { root } = yield* Consumer.Consumer;
  yield* succeeds(["exec", "tsrs", "-p", path.join(root, "packages", folder)]);
  yield* succeeds(["test", "run", `packages/${folder}`]);
});

layer(consumer, { timeout: "5 minutes", excludeTestServices: true, concurrent: CONCURRENT })(
  "release check",
  (it) => {
    describe("the toolbox skill", () => {
      /** Installs every skill the skills CLI offers from this Repo into a new folder, and reads each. */
      const installSkills = Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const dir = yield* fs.makeTempDirectoryScoped({ prefix: "release-check-skill-" });
        const cli = path.join(import.meta.dirname, "../node_modules/skills/bin/cli.mjs");
        const repo = Consumer.repoRoot(path);
        yield* Consumer.run(
          ChildProcess.make("node", [cli, "add", repo, "--yes", "--agent", "claude-code"], {
            cwd: dir,
            env: { DISABLE_TELEMETRY: "1" },
            extendEnv: true,
          }),
        );
        const skills = path.join(dir, ".claude/skills");
        return yield* Effect.forEach(
          yield* fs.readDirectory(skills),
          (name) =>
            Effect.map(fs.readFileString(path.join(skills, name, "SKILL.md")), (text) => ({
              name,
              text,
            })),
          { concurrency: 4 },
        );
      });

      it.effect("is the only skill the skills CLI installs from this Repo", () =>
        Effect.gen(function* () {
          const skills = yield* installSkills;
          expect(skills.map(({ name }) => name)).toEqual(["camocado-toolbox"]);
        }),
      );

      it.effect("names the Usage docs router of every Public package", () =>
        Effect.gen(function* () {
          const { packages } = yield* Consumer.Consumer;
          const [skill] = yield* installSkills;
          const named = skill?.text.match(/node_modules\/\S+\/ai-docs\/\+router\.md/g) ?? [];
          expect(named.toSorted()).toEqual(
            packages.map((name) => `node_modules/${name}/ai-docs/+router.md`).toSorted(),
          );
        }),
      );

      it.effect("names every Public package in its description, which is what loads it", () =>
        Effect.gen(function* () {
          const { packages } = yield* Consumer.Consumer;
          const [skill] = yield* installSkills;
          const description = /^description: .*$/m.exec(skill?.text ?? "")?.[0] ?? "";
          expect(packages.filter((name) => !description.includes(name))).toEqual([]);
        }),
      );

      it.effect("ships in no tarball: it installs from this Repo alone", () =>
        Effect.gen(function* () {
          const { packages } = yield* Consumer.Consumer;
          for (const name of packages) {
            const skill = yield* installedHas({ name, path: "skill" });
            expect({ name, skill }).toEqual({ name, skill: false });
          }
        }),
      );
    });

    describe("the Package skills", () => {
      /** The skills each Public package ships, by the name `skills sync` links it under. */
      const SKILLS = ["camocado-clikit", "camocado-repokit"];

      /**
       * Runs `skills sync` in the consumer's root, as a person does, and gives
       * each skill it linked into `.agents/skills/`: its name, and the folder
       * the link leads to.
       */
      const syncSkills = Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const { root } = yield* Consumer.Consumer;
        const cli = path.join(import.meta.dirname, "../node_modules/skills/bin/cli.mjs");
        yield* Consumer.run(
          // On CI the lock is frozen by default, and a Repo syncing for the first time has none.
          ChildProcess.make("node", [cli, "sync", "-y", "--no-frozen-lockfile"], {
            cwd: root,
            env: { DISABLE_TELEMETRY: "1" },
            extendEnv: true,
          }),
        );
        const skills = path.join(root, ".agents/skills");
        return yield* Effect.forEach((yield* fs.readDirectory(skills)).toSorted(), (name) =>
          Effect.map(fs.realPath(path.join(skills, name)), (dir) => ({ name, dir })),
        );
      });

      /** Each Markdown file in a skill's folder, absolute, with its text. */
      const markdownOf = Effect.fnUntraced(function* (dir: string) {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const files = (yield* filesUnder(dir)).filter((file) => file.endsWith(".md"));
        return yield* Effect.forEach(files, (file) =>
          Effect.map(fs.readFileString(path.join(dir, file)), (text) => ({
            file: path.join(dir, file),
            text,
          })),
        );
      });

      it.effect("are exactly CliKit's and repokit's, linked from node_modules", () =>
        Effect.gen(function* () {
          const path = yield* Path.Path;
          const { root } = yield* Consumer.Consumer;
          const synced = yield* syncSkills;
          expect(synced.map(({ name }) => name)).toEqual(SKILLS);
          for (const { dir } of synced) {
            expect(path.relative(root, dir)).toMatch(/^node_modules\b/);
          }
        }).pipe(ownRepo),
      );

      it.effect("ship in no tarball but CliKit's and repokit's", () =>
        Effect.gen(function* () {
          const { packages } = yield* Consumer.Consumer;
          const shipping = yield* Effect.filter(packages, (name) =>
            installedHas({ name, path: "skills" }),
          );
          expect(shipping.toSorted()).toEqual(["@camocado/clikit", "@camocado/repokit"]);
        }),
      );

      it.effect("link only to files inside their own folder", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const broken: Array<string> = [];
          for (const { name, dir } of yield* syncSkills) {
            for (const { file, text } of yield* markdownOf(dir)) {
              for (const link of relativeLinks(text)) {
                const target = path.resolve(path.dirname(file), link);
                const inside = !path.relative(dir, target).startsWith("..");
                if (!inside || !(yield* fs.exists(target))) {
                  broken.push(`${name}/${path.relative(dir, file)}: ${link}`);
                }
              }
            }
          }
          expect(broken).toEqual([]);
        }).pipe(ownRepo),
      );

      it.effect("name only node_modules paths the Repo has", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const { root } = yield* Consumer.Consumer;
          const named = new Set<string>();
          const missing: Array<string> = [];
          for (const { dir } of yield* syncSkills) {
            for (const { text } of yield* markdownOf(dir)) {
              for (const one of text.match(NODE_MODULES_PATH) ?? []) {
                named.add(one);
              }
            }
          }
          for (const one of named) {
            if (!(yield* fs.exists(path.join(root, one)))) {
              missing.push(one);
            }
          }
          // Each skill names some: a pattern that matched none would pass with nothing checked.
          expect(named.size).toBeGreaterThan(0);
          expect(missing).toEqual([]);
        }).pipe(ownRepo),
      );
    });

    describe("the tarballs", () => {
      it.effect("each carry the build and the source beside it", () =>
        Effect.gen(function* () {
          const { packages } = yield* Consumer.Consumer;
          for (const name of packages) {
            expect({ name, dist: yield* installedHas({ name, path: "dist" }) }).toEqual({
              name,
              dist: true,
            });
            expect({ name, src: yield* installedHas({ name, path: "src" }) }).toEqual({
              name,
              src: true,
            });
          }
        }),
      );

      it.effect("each carry their Usage docs, starting at ai-docs/+router.md", () =>
        Effect.gen(function* () {
          const { packages } = yield* Consumer.Consumer;
          for (const name of packages) {
            const router = yield* installedHas({ name, path: "ai-docs/+router.md" });
            expect({ name, router }).toEqual({ name, router: true });
          }
        }),
      );

      it.effect("each carry the Repo's MIT license", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const { root, packages } = yield* Consumer.Consumer;
          for (const name of packages) {
            const installed = path.join(root, "node_modules", name);
            const { license } = JSON.parse(
              yield* fs.readFileString(path.join(installed, "package.json")),
            );
            const text = yield* fs.readFileString(path.join(installed, "LICENSE"));
            expect({ name, license, mit: text.startsWith("MIT License") }).toEqual({
              name,
              license: "MIT",
              mit: true,
            });
          }
        }),
      );

      it.effect("each carry a README", () =>
        Effect.gen(function* () {
          const { packages } = yield* Consumer.Consumer;
          for (const name of packages) {
            const readme = yield* installedHas({ name, path: "README.md" });
            expect({ name, readme }).toEqual({ name, readme: true });
          }
        }),
      );

      it.effect("list the range of effect they accept, not the catalog it is kept in", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const { root } = yield* Consumer.Consumer;
          const installed = path.join(root, "node_modules/@camocado/clikit/package.json");
          const { peerDependencies } = JSON.parse(yield* fs.readFileString(installed));
          expect(peerDependencies.effect).toMatch(/^~\d+\.\d+\.\d+$/);
        }),
      );

      it.effect("carry what repokit adds to a package, and clikit none of it", () =>
        Effect.gen(function* () {
          expect(yield* installedHas({ name: "@camocado/repokit", path: "templates" })).toBe(true);
          expect(yield* installedHas({ name: "@camocado/clikit", path: "templates" })).toBe(false);
        }),
      );
    });

    describe("rk installed alone", () => {
      it.effect("installs nothing beside it", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const { rkAlone } = yield* Consumer.Consumer;
          const installed = path.join(rkAlone, "node_modules/@camocado/repokit/package.json");
          expect(JSON.parse(yield* fs.readFileString(installed)).dependencies).toBeUndefined();
          const store = yield* fs.readDirectory(path.join(rkAlone, "node_modules/.pnpm"));
          expect(store.filter((entry) => entry.includes("@"))).toEqual([
            expect.stringMatching(/^@camocado\+repokit@/),
          ]);
        }),
      );

      it.effect("ships a source map of its bundle, from src/ and never test/", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const { rkAlone } = yield* Consumer.Consumer;
          const map = path.join(rkAlone, "node_modules/@camocado/repokit/dist/bin.mjs.map");
          const { sources } = JSON.parse(yield* fs.readFileString(map));
          expect(sources).toContain("../src/internal/run.ts");
          expect(sources.filter((source: string) => /(^|\/)test\//.test(source))).toEqual([]);
          // It bundles the Library it is built on as it ships: its build, never its source.
          const fromClikit = sources.filter((source: string) => /\/clikit\//.test(source));
          expect(fromClikit.length).toBeGreaterThan(0);
          expect(fromClikit.filter((source: string) => !/\/clikit\/dist\//.test(source))).toEqual(
            [],
          );
          // Its Pack options are only its Vite config's, so it holds none of them.
          expect(
            fromClikit.filter((source: string) => /\/clikit\/dist\/pack\//.test(source)),
          ).toEqual([]);
          // It works in a Repo, so it holds clikit's repo modules.
          expect(fromClikit.some((source: string) => /\/clikit\/dist\/repo\//.test(source))).toBe(
            true,
          );
        }),
      );

      it.effect(
        "ships the notices of the third-party code its bundle holds, outside its build",
        () =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const { rkAlone } = yield* Consumer.Consumer;
            const installed = path.join(rkAlone, "node_modules/@camocado/repokit");
            const notices = yield* fs.readFileString(
              path.join(installed, "THIRD_PARTY_NOTICES.md"),
            );
            expect(
              (yield* filesUnder(path.join(installed, "dist"))).filter((file) =>
                /licen[cs]e|notice/i.test(file),
              ),
            ).toEqual([]);
            const sections = notices.split(/^## /m).slice(1);
            const named = (name: string) =>
              sections.find((section) => section.startsWith(`${name}@`));
            // clikit is the Repo's own: it ships under repokit's license.
            expect(
              sections.map((section) =>
                section.slice(0, Option.getOrThrow(String.lastIndexOf(section, "@"))),
              ),
            ).toEqual(["@effect/platform-node", "@effect/platform-node-shared", "effect"]);
            expect(named("effect")).toContain("License: MIT");
            expect(named("effect")).toContain("Permission is hereby granted, free of charge");
          }),
      );

      it.effect(
        "pkg check --fix writes a CLI's stub and a Vite config on CliKit's Pack options, which build it",
        () =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const { rk, rkAlone } = yield* Consumer.Consumer;
            const dir = yield* writeCli({
              name: "tool",
              devDependencies: EDIT_CONFIG_DEPENDENCIES,
            });
            const result = yield* rk(["pkg", "check", "--fix", "--no-input"]);
            expect(result).toMatchObject({ exitCode: 0 });
            const templates = path.join(rkAlone, "node_modules/@camocado/repokit/templates/build");
            const shipped = (file: string) => fs.readFileString(path.join(templates, file));
            expect(yield* fs.readFileString(path.join(dir, "bin/bin.mjs"))).toBe(
              yield* shipped("bin.mjs"),
            );
            const config = yield* fs.readFileString(path.join(dir, "vite.config.ts"));
            expect(config).toBe(yield* shipped("vite.config.ts"));
            expect(config).toContain('from "@camocado/clikit/pack/Pack"');
            expect(yield* fs.exists(path.join(dir, "rk.pack.ts"))).toBe(false);
            expect(yield* rk(["pkg", "check", "--no-input"])).toMatchObject({ exitCode: 0 });

            const built = yield* buildCli("tool");
            expect(built, built.stdout + built.stderr).toMatchObject({ exitCode: 0 });
            expect(yield* fs.exists(path.join(dir, "dist/bin.mjs"))).toBe(true);
            expect(yield* fs.exists(path.join(dir, "dist/bin.mjs.map"))).toBe(true);
            const notices = yield* fs.readFileString(path.join(dir, "THIRD_PARTY_NOTICES.md"));
            expect(notices).toContain("## effect@");
            expect(notices).toContain("## @effect/platform-node@");
          }).pipe(ownRepo),
      );

      it.effect("a CLI's build fails on a package outside its devDependencies' tree", () =>
        Effect.gen(function* () {
          const { rk } = yield* Consumer.Consumer;
          // The script imports @effect/platform-node, which no devDependency leads to.
          const { "@effect/platform-node": _left, ...devDependencies } = EDIT_CONFIG_DEPENDENCIES;
          yield* writeCli({ name: "outside", devDependencies });
          expect(yield* rk(["pkg", "check", "--fix", "--no-input"])).toMatchObject({ exitCode: 0 });
          const built = yield* buildCli("outside");
          expect(built.exitCode).not.toBe(0);
          expect(built.stdout + built.stderr).toMatch(
            /@effect\/platform-node\S* is located in \S*node_modules\S* but is not included in \S*deps\.onlyBundle/,
          );
        }).pipe(ownRepo),
      );

      for (const { what, manifest, problem } of [
        {
          what: "isn't a JSON object",
          manifest: "[]",
          problem: "isn't a JSON object: Expected object",
        },
        {
          what: "isn't JSON",
          manifest: "{",
          problem: "isn't a JSON object: Expected a valid JSON string",
        },
        {
          what: "has an invalid dependency field",
          manifest: '{ "name": "broken", "dependencies": [] }',
          problem: "has an invalid dependencies field",
        },
      ]) {
        it.effect(`a CLI's build fails naming a dependency's package.json that ${what}`, () =>
          Effect.gen(function* () {
            const { rk } = yield* Consumer.Consumer;
            const dir = yield* writeCli({
              name: "broken-dependency",
              devDependencies: { ...EDIT_CONFIG_DEPENDENCIES, broken: "*" },
            });
            yield* installInto({ dir, name: "broken", files: { "package.json": manifest } });
            expect(yield* rk(["pkg", "check", "--fix", "--no-input"])).toMatchObject({
              exitCode: 0,
            });
            const built = yield* buildCli("broken-dependency");
            expect(built.exitCode).not.toBe(0);
            // As `/` paths, whatever separator the platform names files with.
            expect((built.stdout + built.stderr).replaceAll("\\", "/")).toContain(
              `broken-dependency/node_modules/broken/package.json ${problem}`,
            );
          }).pipe(ownRepo),
        );
      }

      it.effect(
        "a CLI bundles a package with an object license, listed as none declared, and an unread field that is invalid",
        () =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const { rk } = yield* Consumer.Consumer;
            const dir = yield* writeCli({
              name: "legacy-dependency",
              devDependencies: { ...EDIT_CONFIG_DEPENDENCIES, legacy: "*" },
            });
            yield* installInto({
              dir,
              name: "legacy",
              files: {
                // Old packages give their license as an object.
                "package.json": JSON.stringify({
                  name: "legacy",
                  version: "1.2.3",
                  main: "index.js",
                  license: { type: "MIT" },
                  devDependencies: [],
                }),
                "index.js": 'console.log("legacy");\n',
              },
            });
            yield* fs.writeFileString(path.join(dir, "src/bin.ts"), 'import "legacy";\n');
            expect(yield* rk(["pkg", "check", "--fix", "--no-input"])).toMatchObject({
              exitCode: 0,
            });
            const built = yield* buildCli("legacy-dependency");
            expect(built, built.stdout + built.stderr).toMatchObject({ exitCode: 0 });
            expect(yield* fs.readFileString(path.join(dir, "THIRD_PARTY_NOTICES.md"))).toContain(
              "## legacy@1.2.3\n\nLicense: none declared\n",
            );
          }).pipe(ownRepo),
      );

      it.effect(
        "preserves a local setting added to the generated Vite config across repeated fixes",
        () =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const { root, rk, node } = yield* Consumer.Consumer;
            const dir = path.join(root, "packages/with-vite");
            yield* fs.makeDirectory(dir, { recursive: true });
            yield* writeUsageDocs(dir);
            yield* fs.writeFileString(
              path.join(dir, "package.json"),
              JSON.stringify({
                name: "@acme-public/with-vite",
                type: "module",
                bin: { "with-vite": "./src/bin.ts" },
                exports: { "./package.json": "./package.json" },
                // Listed, so no fix adds it and installs.
                devDependencies: { "@camocado/clikit": "*" },
              }),
            );
            const fix = () => rk(["pkg", "check", "--fix", "--no-input"]);
            expect(yield* fix()).toMatchObject({ exitCode: 0 });
            const file = path.join(dir, "vite.config.ts");
            const entry = yield* fs.readFileString(file);
            const local = entry.replace("export default ", "const defaults = ");
            yield* fs.writeFileString(
              file,
              local + '\nexport default { ...defaults, test: { name: "original-test" } };\n',
            );
            expect(yield* fix()).toMatchObject({ exitCode: 0 });
            expect(yield* fix()).toMatchObject({ exitCode: 0 });
            const config = yield* node([
              "--input-type=module",
              "-e",
              [
                'const { default: config } = await import("./packages/with-vite/vite.config.ts");',
                "process.stdout.write(JSON.stringify({ name: config.test?.name, entry: config.pack.entry }));",
              ].join("\n"),
            ]);
            expect(config.exitCode).toBe(0);
            expect(JSON.parse(config.stdout)).toEqual({
              name: "original-test",
              entry: { bin: "src/bin.ts" },
            });
            expect(yield* rk(["pkg", "check", "--no-input"])).toMatchObject({ exitCode: 0 });
          }).pipe(ownRepo),
      );
    });

    describe("a public Library rk sets up", () => {
      it.effect("builds as one cached step, which drops a deleted module's output", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const { root, rk, vp } = yield* Consumer.Consumer;
          const dir = path.join(root, "packages/lib");
          yield* fs.makeDirectory(path.join(dir, "src"), { recursive: true });
          yield* writeUsageDocs(dir);
          yield* fs.writeFileString(
            path.join(dir, "package.json"),
            JSON.stringify({
              name: "@acme-public/lib",
              version: "0.0.0",
              type: "module",
              exports: { "./package.json": "./package.json", "./*": "./src/*.ts" },
            }),
          );
          yield* fs.writeFileString(
            path.join(dir, "tsconfig.json"),
            JSON.stringify({
              extends: "../../tsconfig.base.json",
              include: ["src"],
              compilerOptions: { module: "nodenext", target: "es2025", noEmit: true, types: [] },
            }),
          );
          yield* fs.writeFileString(path.join(dir, "src/kept.ts"), "export const kept = 1;\n");
          yield* fs.writeFileString(path.join(dir, "src/gone.ts"), "export const gone = 1;\n");
          expect(yield* rk(["pkg", "check", "--fix", "--no-input"])).toMatchObject({ exitCode: 0 });

          // Cached as one step, so a replayed build can't keep a clean it skipped, or skip one it kept.
          const plan = yield* vp([
            "run",
            "--dry-run",
            "--json",
            "--filter",
            "@acme-public/lib",
            "build",
          ]);
          expect(plan, plan.stderr).toMatchObject({ exitCode: 0 });
          expect(JSON.parse(plan.stdout).plan["packages/lib#build"].steps).toHaveLength(1);

          // Whether a build runs or replays from the cache, which a vp run under
          // another never does, what it leaves in dist/ is the same.
          const build = Effect.gen(function* () {
            const ran = yield* vp(["run", "--filter", "@acme-public/lib", "build"]);
            expect(ran, ran.stdout + ran.stderr).toMatchObject({ exitCode: 0 });
            const built = yield* fs.readDirectory(path.join(dir, "dist"));
            return built.filter((file) => !file.endsWith(".tsbuildinfo")).toSorted();
          });
          const outputs = (module: string) =>
            [".d.ts", ".d.ts.map", ".js", ".js.map"].map((extension) => module + extension);
          const both = [...outputs("gone"), ...outputs("kept")];

          expect(yield* build).toEqual(both);
          expect(yield* build).toEqual(both);
          yield* fs.remove(path.join(dir, "src/gone.ts"));
          expect(yield* build).toEqual(outputs("kept"));
          yield* fs.remove(path.join(dir, "dist"), { recursive: true });
          expect(yield* build).toEqual(outputs("kept"));
        }).pipe(ownRepo),
      );
    });

    describe("rk from node_modules", () => {
      it.effect("starts and prints its help", () =>
        Effect.gen(function* () {
          const { rk } = yield* Consumer.Consumer;
          const result = yield* rk(["--help"]);
          expect(result).toMatchObject({ exitCode: 0 });
          expect(result.stdout).toContain("pkg");
        }),
      );

      it.effect(
        "init set the Repo up, its compiler found in the root, naming a JSON Schema the install has",
        () =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const { root } = yield* Consumer.Consumer;
            const file = path.join(root, ".rk/settings.json");
            const settings = JSON.parse(yield* fs.readFileString(file));
            expect(settings).toMatchObject({
              privateScope: "@acme",
              publicScope: "@acme-public",
              tsCompiler: "tsrs",
              effectTsGo: true,
            });
            const schema = path.resolve(path.dirname(file), settings.$schema);
            expect(JSON.parse(yield* fs.readFileString(schema)).required).toEqual([
              "privateScope",
              "publicScope",
              "tsCompiler",
              "effectTsGo",
            ]);
          }),
      );

      it.effect("jsdoc check allows an example's unused constant", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const { root, rk } = yield* Consumer.Consumer;
          const dir = path.join(root, "packages/documented");
          yield* fs.makeDirectory(path.join(dir, "src"), { recursive: true });
          yield* fs.writeFileString(
            path.join(dir, "package.json"),
            JSON.stringify({ name: "@acme/documented", private: true, type: "module" }),
          );
          // The example's unused constant is an error here, unless jsdoc check allows it.
          yield* fs.writeFileString(
            path.join(dir, "tsconfig.json"),
            JSON.stringify({
              compilerOptions: {
                strict: true,
                noEmit: true,
                noUnusedLocals: true,
                moduleDetection: "force",
                types: [],
              },
            }),
          );
          yield* fs.writeFileString(
            path.join(dir, "src/one.ts"),
            "/**\n * ```ts\n * const shown = 1\n * ```\n */\nexport const one = 1;\n",
          );
          // With the compiler init found, installed from the root's devDependencies.
          const result = yield* rk(["jsdoc", "check", "--json"]);
          expect(result).toMatchObject({ exitCode: 0 });
          expect(JSON.parse(result.stdout)).toMatchObject({
            checked: 1,
            packages: [{ packageName: "@acme/documented", examples: 1 }],
          });
        }).pipe(ownRepo),
      );

      it.effect(
        "pkg add creates CLIs, private and public, that typecheck, pass their tests and run by name",
        () =>
          Effect.gen(function* () {
            const { rk, vp, node } = yield* Consumer.Consumer;
            const clis = [
              { command: "cli-private", name: "@acme/cli-private", visibility: "private" },
              { command: "cli-public", name: "@acme-public/cli-public", visibility: "public" },
            ];
            yield* Effect.forEach(clis, ({ command, name, visibility }) =>
              addPackage({ folder: command, kind: "cli", name, visibility }),
            );
            // CI installs with a frozen lockfile unless told not to.
            yield* succeeds(["install", "--no-frozen-lockfile"]);
            const checked = yield* rk(["pkg", "check", "--no-input"]);
            expect(checked, checked.stderr).toMatchObject({ exitCode: 0 });

            for (const { command } of clis) {
              yield* typechecksAndPasses(command);
            }

            const greet = (command: string) => vp(["exec", command, "greet", "Ada", "--json"]);
            // The private one runs from source; the public one's stub says to build first.
            const fromSource = yield* greet("cli-private");
            expect(fromSource, fromSource.stderr).toMatchObject({ exitCode: 0 });
            expect(JSON.parse(fromSource.stdout)).toEqual({ greeting: "Hello, Ada!" });
            // Its help goes by the same name, not the Starter's placeholder.
            const help = yield* succeeds(["exec", "cli-private", "--help"]);
            expect(help.stdout).toContain("cli-private <subcommand>");
            expect(help.stdout).toContain("greet");
            expect(help.stdout).not.toContain("mycli");
            // By its path too, as pkg add says to try it.
            const byPath = yield* node([
              "packages/cli-private/src/bin.ts",
              "greet",
              "Ada",
              "--json",
            ]);
            expect(byPath, byPath.stderr).toMatchObject({ exitCode: 0 });
            const unbuilt = yield* greet("cli-public");
            expect(unbuilt.exitCode).toBe(1);
            expect(unbuilt.stderr).toContain("@acme-public/cli-public isn't built: run vpr build");

            const built = yield* buildCli("cli-public");
            expect(built, built.stdout + built.stderr).toMatchObject({ exitCode: 0 });
            const stubByPath = yield* node(["packages/cli-public/bin/bin.mjs", "greet", "Ada"]);
            expect(stubByPath, stubByPath.stderr).toMatchObject({ exitCode: 0 });
            const fromBundle = yield* greet("cli-public");
            expect(fromBundle, fromBundle.stderr).toMatchObject({ exitCode: 0 });
            expect(JSON.parse(fromBundle.stdout)).toEqual({ greeting: "Hello, Ada!" });
          }).pipe(ownRepo),
      );

      it.effect(
        "pkg add creates Libraries, private and public, that typecheck, pass their tests and build",
        () =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const { root, rk } = yield* Consumer.Consumer;
            const libraries = [
              { folder: "lib-private", name: "@acme/lib-private", visibility: "private" },
              { folder: "lib-public", name: "@acme-public/lib-public", visibility: "public" },
            ];
            yield* Effect.forEach(libraries, (library) =>
              addPackage({ ...library, kind: "library" }),
            );
            // CI installs with a frozen lockfile unless told not to.
            yield* succeeds(["install", "--no-frozen-lockfile"]);
            expect(yield* rk(["pkg", "check", "--no-input"])).toMatchObject({ exitCode: 0 });

            // The public one runs its build, so it is built before anything imports it.
            yield* succeeds(["run", "--filter", "@acme-public/lib-public", "build"]);
            for (const { folder } of libraries) {
              yield* typechecksAndPasses(folder);
            }
            const examples = yield* rk(["jsdoc", "check", "--json"]);
            expect(examples, examples.stderr).toMatchObject({ exitCode: 0 });
            expect(JSON.parse(examples.stdout).packages).toEqual(
              expect.arrayContaining(
                libraries.map(({ name }) =>
                  expect.objectContaining({ packageName: name, examples: 1 }),
                ),
              ),
            );

            const packs = yield* fs.makeTempDirectoryScoped({ prefix: "release-check-library-" });
            const dir = path.join(root, "packages/lib-public");
            yield* succeeds(["exec", "pnpm", "-C", dir, "pack", "--pack-destination", packs]);
            const [tarball = ""] = yield* fs.readDirectory(packs);
            const packed = yield* succeeds([
              ...["exec", "tar", "-xOf", path.join(packs, tarball), "package/package.json"],
            ]);
            expect(JSON.parse(packed.stdout).peerDependencies.effect).toMatch(/^~\d+\.\d+\.\d+$/);

            // Its removal changes only Markdown beside the install, which a Repo may have vp fmt
            // ignore, as this one does, and leaves no AI docs of it behind.
            yield* fs.writeFileString(
              path.join(root, "vite.config.ts"),
              'export default { run: { cache: true }, fmt: { ignorePatterns: ["**/*.md"] } };\n',
            );
            const removed = yield* rk([
              ...["pkg", "rm", "@acme-public/lib-public", "--auto-confirm", "--no-input"],
            ]);
            expect(removed, removed.stderr).toMatchObject({ exitCode: 0 });
            expect(yield* fs.exists(path.join(root, "ai-docs/lib-public"))).toBe(false);
          }).pipe(ownRepo),
      );
    });

    describe("rk ai-doc area add from node_modules", () => {
      it.effect("creates every file of an area, the empty ones included", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const { root, rk } = yield* Consumer.Consumer;
          const result = yield* rk([
            ...["ai-doc", "area", "add", "finance", "--purpose", "invoices and tax."],
            "--no-input",
          ]);
          expect(result).toMatchObject({ exitCode: 0, stderr: "" });
          const created = (yield* fs.readDirectory(path.join(root, "work"), { recursive: true }))
            // As `/` paths, whatever separator the platform lists them with.
            .map((file) => file.split(path.sep).join("/"));
          expect(created).toEqual(
            expect.arrayContaining([
              "+router.md",
              "GLOSSARY.md",
              "finance/_ai-docs/+router.md",
              "finance/_ai-docs/GLOSSARY.md",
              "finance/_inbox/.gitkeep",
              "finance/_outbox/.gitkeep",
              "finance/_tmp/.gitkeep",
            ]),
          );
        }).pipe(ownRepo),
      );
    });

    describe("each Library from node_modules", () => {
      it.effect("imports by subpath, one module per subpath", () =>
        Effect.gen(function* () {
          const { node } = yield* Consumer.Consumer;
          const result = yield* node([
            "--input-type=module",
            "-e",
            [
              'const draft = await import("@camocado/clikit/Draft");',
              'const tsConfig = await import("@camocado/clikit/repo/TsConfig");',
              "console.log(JSON.stringify({",
              "  draft: typeof draft.layerFileSystem,",
              "  tsConfig: typeof tsConfig.edit,",
              "}));",
            ].join("\n"),
          ]);
          expect(result).toMatchObject({ exitCode: 0, stderr: "" });
          expect(JSON.parse(result.stdout)).toEqual({ draft: "object", tsConfig: "function" });
        }),
      );

      it.effect(
        "exports the pieces of a lint config from @camocado/oxlint's root, beside its plugin",
        () =>
          Effect.gen(function* () {
            const { node } = yield* Consumer.Consumer;
            const result = yield* node([
              "--input-type=module",
              "-e",
              [
                'const oxlint = await import("@camocado/oxlint");',
                "console.log(JSON.stringify({",
                "  plugin: oxlint.default.meta.name,",
                "  recommended: typeof oxlint.recommended.rules,",
                "  allOff: typeof oxlint.Presets.allOff,",
                "  relativeSrc: typeof oxlint.RestrictedImports.relativeSrc.regex,",
                "  jsonParse: oxlint.RestrictedProperties.jsonParse.property,",
                "}));",
              ].join("\n"),
            ]);
            expect(result).toMatchObject({ exitCode: 0, stderr: "" });
            expect(JSON.parse(result.stdout)).toEqual({
              plugin: "camocado",
              recommended: "object",
              allOff: "function",
              relativeSrc: "string",
              jsonParse: "parse",
            });
          }),
      );

      it.effect("has JavaScript and declaration maps for each module and ships their source", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const { root, packages } = yield* Consumer.Consumer;
          const libraries = packages.filter((name) => name !== REPOKIT);
          expect(libraries.length).toBeGreaterThan(0);
          for (const name of libraries) {
            const installed = path.join(root, "node_modules", name);
            const built = yield* filesUnder(path.join(installed, "dist"));
            const sources = (yield* filesUnder(path.join(installed, "src"))).filter(
              (file) => file.endsWith(".ts") && !file.endsWith(".d.ts"),
            );
            expect(sources.length).toBeGreaterThan(0);
            for (const extension of [".js", ".d.ts", ".js.map", ".d.ts.map"]) {
              const expected = sources.map((file) => file.slice(0, -3) + extension).sort();
              const actual = built.filter((file) => file.endsWith(extension)).sort();
              expect(actual, `${name} ${extension}`).toEqual(expected);
            }
            for (const map of built.filter((file) => file.endsWith(".map"))) {
              const file = path.join(installed, "dist", map);
              const source = path.join(
                installed,
                "src",
                map.replace(/(?:\.d\.ts|\.js)\.map$/, ".ts"),
              );
              const { sources } = JSON.parse(yield* fs.readFileString(file));
              expect(sources, `${name}/dist/${map}`).toEqual([
                path.relative(path.dirname(file), source).split(path.sep).join("/"),
              ]);
            }
          }
        }),
      );

      it.effect("has declarations that type-check without skipLibCheck", () =>
        Effect.gen(function* () {
          const path = yield* Path.Path;
          const { root, packages } = yield* Consumer.Consumer;
          const libraries = packages.filter((name) => name !== REPOKIT);
          const files: Array<string> = [];
          for (const name of libraries) {
            const dist = path.join(root, "node_modules", name, "dist");
            for (const file of yield* filesUnder(dist)) {
              if (file.endsWith(".d.ts")) files.push(path.join(dist, file));
            }
          }
          expect(files.length).toBeGreaterThan(0);
          // Each shipped declaration checked, as skipLibCheck skips it.
          yield* typechecks({ folder: "declarations-check", files });
        }).pipe(ownRepo),
      );

      it.effect("keeps its internal modules its own, each source folder's included", () =>
        Effect.gen(function* () {
          const path = yield* Path.Path;
          const { root, packages } = yield* Consumer.Consumer;
          const libraries = packages.filter((name) => name !== REPOKIT);
          // The internal modules each Library ships, so `exports`, not a missing file, refuses them.
          const specifiers: Array<string> = [];
          for (const name of libraries) {
            const modules = (yield* filesUnder(path.join(root, "node_modules", name, "dist")))
              .map((file) => file.split(path.sep).join("/"))
              .filter((file) => /(^|\/)internal\/.*\.js$/.test(file));
            expect(modules.length, name).toBeGreaterThan(0);
            specifiers.push(...modules.map((file) => `${name}/${file.slice(0, -3)}`));
          }
          const codes = yield* importing(specifiers);
          expect(specifiers.map((specifier, index) => [specifier, codes[index]])).toEqual(
            specifiers.map((specifier) => [specifier, "ERR_PACKAGE_PATH_NOT_EXPORTED"]),
          );
        }),
      );
    });

    describe("clikit's repo modules from node_modules", () => {
      it.effect("import from @camocado/clikit/repo, and not from the root", () =>
        Effect.gen(function* () {
          const { node } = yield* Consumer.Consumer;
          const result = yield* node([
            "--input-type=module",
            "-e",
            [
              'const repo = await import("@camocado/clikit/repo");',
              'const packageJson = await import("@camocado/clikit/repo/PackageJson");',
              'const root = await import("@camocado/clikit");',
              "console.log(JSON.stringify({",
              "  same: repo.PackageJson.edit === packageJson.edit,",
              "  repo: typeof repo.Repo.layer,",
              '  inRoot: "PackageJson" in root,',
              "}));",
            ].join("\n"),
          ]);
          expect(result).toMatchObject({ exitCode: 0, stderr: "" });
          expect(JSON.parse(result.stdout)).toEqual({ same: true, repo: "object", inRoot: false });
        }),
      );
    });

    describe("clikit's test support from node_modules", () => {
      it.effect("imports from @camocado/clikit/testing, and not from the root", () =>
        Effect.gen(function* () {
          const { node } = yield* Consumer.Consumer;
          const result = yield* node([
            "--input-type=module",
            "-e",
            [
              'const testing = await import("@camocado/clikit/testing");',
              'const root = await import("@camocado/clikit");',
              "console.log(JSON.stringify({",
              "  testDraft: typeof testing.TestDraft.layer,",
              "  testCli: typeof testing.TestCli.run,",
              '  inRoot: "TestDraft" in root || "TestCli" in root,',
              "}));",
            ].join("\n"),
          ]);
          expect(result).toMatchObject({ exitCode: 0, stderr: "" });
          expect(JSON.parse(result.stdout)).toEqual({
            testDraft: "function",
            testCli: "function",
            inRoot: false,
          });
        }),
      );
    });

    describe("repokit from node_modules", () => {
      it.effect("is a CLI: nothing in it can be imported", () =>
        Effect.gen(function* () {
          const codes = yield* importing(["", "/bin", "/index"].map((path) => `${REPOKIT}${path}`));
          expect(codes).toEqual([
            "ERR_PACKAGE_PATH_NOT_EXPORTED",
            "ERR_PACKAGE_PATH_NOT_EXPORTED",
            "ERR_PACKAGE_PATH_NOT_EXPORTED",
          ]);
        }),
      );
    });

    describe("a read-only CLI on clikit's repo modules, from node_modules", () => {
      it.effect("finds the Repo's tools and packages, through a Draft layer", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const { root, node } = yield* Consumer.Consumer;
          const script = path.join(root, "read-repo.mjs");
          yield* fs.writeFileString(script, READ_REPO);
          const result = yield* node([script, root]);
          expect(result).toMatchObject({ exitCode: 0, stderr: "" });
          expect(JSON.parse(result.stdout)).toEqual({
            packageManager: "pnpm",
            root: { name: "consumer" },
          });
        }).pipe(ownRepo),
      );
    });

    describe("clikit's README, from node_modules", () => {
      it.effect("has an example CLI that type-checks", () =>
        Effect.gen(function* () {
          // Node strips the types without checking them, so a consumer's own check does.
          yield* typechecks({ folder: "readme-check", files: [yield* writeReadmeExample] });
        }).pipe(ownRepo),
      );

      it.effect("has an example CLI whose --dry-run writes nothing", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const { root, node } = yield* Consumer.Consumer;
          const example = yield* writeReadmeExample;
          const todo = path.join(root, "todo.json");
          // As JSON, since its text is styled whenever the terminal takes colour.
          const preview = yield* node([example, "add", "Write the README", "--dry-run", "--json"]);
          expect(preview, preview.stderr).toMatchObject({ exitCode: 0, stderr: "" });
          expect(JSON.parse(preview.stdout)).toMatchObject({
            dryRun: true,
            changes: [{ _tag: "Create", path: todo }],
          });
          expect(yield* fs.exists(todo)).toBe(false);
        }).pipe(ownRepo),
      );

      it.effect("has an example CLI that adds a task to todo.json", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const { root, node } = yield* Consumer.Consumer;
          const example = yield* writeReadmeExample;
          const todo = path.join(root, "todo.json");
          const added = yield* node([example, "add", "Write the README", "--json"]);
          expect(added, added.stderr).toMatchObject({ exitCode: 0, stderr: "" });
          expect(JSON.parse(added.stdout)).toMatchObject({
            dryRun: false,
            changes: [{ _tag: "Create", path: todo }],
          });
          expect(JSON.parse(yield* fs.readFileString(todo))).toEqual(["Write the README"]);
        }).pipe(ownRepo),
      );
    });

    describe("a file-changing CLI on clikit alone, from node_modules", () => {
      it.effect("edits a JSON file on the disk through the Draft", () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const { root, node } = yield* Consumer.Consumer;
          const config = path.join(root, "config/settings.json");
          yield* fs.makeDirectory(path.dirname(config), { recursive: true });
          yield* fs.writeFileString(config, '{\n\t"name": "acme",\n\t"debug": true\n}\n');
          const script = path.join(root, "edit-config.mjs");
          yield* fs.writeFileString(script, EDIT_CONFIG);
          const result = yield* node([script, config]);
          expect(result).toMatchObject({ exitCode: 0, stderr: "" });
          expect(JSON.parse(result.stdout)).toEqual({
            dryRun: false,
            changes: [{ _tag: "Update", path: config }],
            runs: [],
            userRuns: [],
          });
          expect(yield* fs.readFileString(config)).toBe(
            '{\n\t"name": "acme",\n\t"debug": false\n}\n',
          );
        }).pipe(ownRepo),
      );

      it.effect(
        "bundles none of clikit's repo modules, built with the Pack options rk writes",
        () =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const { rk } = yield* Consumer.Consumer;
            const dir = yield* writeCli({
              name: "edit-config",
              devDependencies: EDIT_CONFIG_DEPENDENCIES,
            });
            const fixed = yield* rk(["pkg", "check", "--fix", "--no-input"]);
            expect(fixed, fixed.stdout + fixed.stderr).toMatchObject({ exitCode: 0 });
            const built = yield* buildCli("edit-config");
            expect(built, built.stdout + built.stderr).toMatchObject({ exitCode: 0 });
            const map = path.join(dir, "dist/bin.mjs.map");
            const { sources } = JSON.parse(yield* fs.readFileString(map));
            const fromClikit = sources.filter((source: string) =>
              /\/@camocado\/clikit\/dist\//.test(source),
            );
            // It holds clikit's modules, so a bundle without the repo ones is tree-shaking's doing.
            expect(fromClikit.length).toBeGreaterThan(0);
            expect(
              fromClikit.filter((source: string) =>
                /\/@camocado\/clikit\/dist\/repo\//.test(source),
              ),
            ).toEqual([]);
          }).pipe(ownRepo),
      );
    });
  },
);

/** What `EDIT_CONFIG` imports, as a CLI's devDependencies list it. */
const EDIT_CONFIG_DEPENDENCIES = {
  "@camocado/clikit": "*",
  "@effect/platform-node": "catalog:effect",
  effect: "catalog:effect",
};

/**
 * A script of a CLI built on CliKit alone: turns `debug` off in the
 * JSON file it is given, commits, and prints the Result as JSON.
 */
const EDIT_CONFIG = `
import { NodeServices } from "@effect/platform-node";
import { Draft, DryRun, Json } from "@camocado/clikit";
import { Effect, Layer } from "effect";

const [file] = process.argv.slice(2);
const program = Effect.gen(function* () {
  yield* Json.edit(file, (json) => ({ ...json, debug: false }));
  const draft = yield* Draft.Draft;
  return yield* draft.commit;
}).pipe(
  Effect.provideService(DryRun.DryRun, false),
  Effect.provide(Draft.layerFileSystem.pipe(Layer.provide(NodeServices.layer))),
);
console.log(JSON.stringify(await Effect.runPromise(program)));
`;

/**
 * A script of a CLI built on clikit's repo modules without repokit: prints the package
 * manager of the Repo it is given, and what its root is, as JSON.
 */
const READ_REPO = `
import { NodeServices } from "@effect/platform-node";
import { CliKit, Draft } from "@camocado/clikit";
import { Repo, Toolchain, VitePlus } from "@camocado/clikit/repo";
import { Effect, Layer } from "effect";

const [root] = process.argv.slice(2);
const program = Effect.gen(function* () {
  const { packageManager } = yield* Toolchain.Toolchain;
  const packages = yield* (yield* Repo.Repo).packages;
  const { name } = packages.find(({ patterns }) => patterns.length === 0).manifest;
  return { packageManager, root: { name } };
}).pipe(
  Effect.provide(
    Repo.layer.pipe(
      Layer.provideMerge(Toolchain.layer({ packageManagers: [VitePlus.pnpm] })),
      Layer.merge(Draft.layerFileSystem),
      Layer.provide(Layer.succeed(CliKit.Root, root)),
      Layer.provide(NodeServices.layer),
    ),
  ),
);
console.log(JSON.stringify(await Effect.runPromise(program)));
`;
