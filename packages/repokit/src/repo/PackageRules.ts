/**
 * The rules `pkg check` holds the Repo's packages to, and the order they run in.
 *
 * `check` runs them all, and reports to `Findings`. A planner that changes a
 * package ends with `sync`, which applies what the rules on each package fix.
 * Either way they read and change the Repo through the Draft, as the run has
 * left it.
 *
 * Paths are absolute, under the Repo's real root, and relative, with `/`, only
 * in text written into config files and as a package's folder from the root.
 */
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import type * as Schema from "effect/Schema";
import * as Draft from "@camocado/clikit/Draft";
import * as Findings from "@camocado/clikit/Findings";
import * as PackageJson from "@camocado/clikit/repo/PackageJson";
import * as TsConfig from "@camocado/clikit/repo/TsConfig";
import * as Members from "./Members.ts";
import * as Packages from "./Packages.ts";
import * as Settings from "./Settings.ts";
import * as Templates from "./Templates.ts";
import * as Workspaces from "./Workspaces.ts";
import * as BuildConfig from "./internal/buildConfig.ts";
import * as Catalogs from "./internal/catalogs.ts";
import * as CliBuild from "./internal/cliBuild.ts";
import * as Dependencies from "./internal/dependencies.ts";
import * as Fragments from "./internal/fragments.ts";
import * as InternalExports from "./internal/internalExports.ts";
import * as Paths from "./internal/paths.ts";
import * as PublishFields from "./internal/publishFields.ts";
import * as RepoDependencies from "./internal/repoDependencies.ts";
import * as SourceImports from "./internal/sourceImports.ts";
import * as ViteConfigs from "./internal/viteConfigs.ts";
import * as ViteOverride from "./internal/viteOverride.ts";

/** Reports the files and fields a private package may need a person to remove. */
const privateLeftovers = Effect.fnUntraced(function* (options: {
  readonly member: Members.Member;
  readonly manifest: string;
}) {
  const { member, manifest } = options;
  const findings = yield* Findings.Findings;
  const path = yield* Path.Path;
  const fix = Findings.manual("delete it, or make the package public");
  if (member.hasBuildConfig) {
    yield* findings.report({
      location: path.join(member.dir.absolute, BuildConfig.BUILD_CONFIG),
      problem: "private package has a build config",
      fix,
    });
  }
  if (member.manifest.publishConfig !== undefined) {
    yield* findings.report({
      location: manifest,
      problem: "private package has publishConfig",
      fix,
    });
  }
});

/**
 * Each `workspace:` dependency whose name no member has, which pnpm would
 * refuse at the next install. A member of the same unscoped name is the likely fix.
 */
const unresolvedWorkspaceDependencies = (options: {
  readonly member: Members.Member;
  readonly manifest: string;
  readonly byName: ReadonlyMap<string, Members.Member>;
  /** Those of `byName` an entry may name: all but the apps. */
  readonly dependable: ReadonlyMap<string, Members.Member>;
}): ReadonlyArray<Findings.Reported> => {
  const { member, manifest, byName, dependable } = options;
  return PackageJson.repoDependencies(member.manifest)
    .filter(({ name }) => !byName.has(name))
    .map(({ field, name, specifier }) => {
      const candidates = [...dependable.keys()].filter(
        (candidate) =>
          candidate !== name &&
          PackageJson.splitName(candidate).unscoped === PackageJson.splitName(name).unscoped,
      );
      const advice =
        candidates.length === 0
          ? "rename it or remove it"
          : `did you mean ${candidates.sort().join(" or ")}?`;
      return {
        location: manifest,
        problem: `${field} has ${name} (${specifier}), but no package in the Repo is named that`,
        fix: Findings.manual(advice),
      };
    });
};

/**
 * A package with a `bin` that isn't a CLI, since it has something to import,
 * is neither kind: a CLI only runs, and a Library is only imported. Splitting
 * it is a person's to do.
 */
const bothKinds = (options: {
  readonly member: Members.Member;
  readonly manifest: string;
}): ReadonlyArray<Findings.Reported> => {
  const { member, manifest } = options;
  if (member.manifest.bin === undefined || Packages.kindOf(member) === "cli") return [];
  const others = Packages.otherEntryPoints(member);
  const imports =
    others.length === 0
      ? "no exports, so every file can be imported"
      : `exports more than ./package.json (${others.join(", ")})`;
  // npm installs no command for a lone file in a package with no name.
  const names = PackageJson.binNames(member.manifest);
  const bin = names.length === 0 ? "a bin" : `a bin (${names.join(", ")})`;
  return [
    {
      location: manifest,
      problem: `has ${bin} and ${imports}, but a package is a CLI or a Library`,
      fix: Findings.manual("split it into a Library and a CLI that depends on it"),
    },
  ];
};

/** What npm takes after a scope, as far as a rename needs to know. */
const UNSCOPED_NAME = /^[a-z0-9][a-z0-9._~-]*$/;

/**
 * The name a member has once it is in the scope its visibility gives it, and
 * whether it can have that one: npm may not take it, or another member has it.
 */
const nameInScope = (options: {
  readonly name: string;
  readonly member: Members.Member;
  readonly members: ReadonlyArray<Members.Member>;
  readonly settings: Settings.Settings;
}) => {
  const { name, member, members, settings } = options;
  const visibility = Packages.isPrivate(member) ? "private" : "public";
  const key = Settings.SCOPE_SETTING[visibility];
  const scope = Settings.scopeFor({ settings, visibility });
  const { scope: own, unscoped } = PackageJson.splitName(name);
  const renamed = `${scope}/${unscoped}`;
  const availability = !UNSCOPED_NAME.test(unscoped)
    ? ("invalid" as const)
    : members.some(
          (other) => other.dir.absolute !== member.dir.absolute && other.manifest.name === renamed,
        )
      ? ("taken" as const)
      : ("free" as const);
  return { visibility, key, scope, own, unscoped, renamed, availability };
};

/** What the rules on a member's name read. */
interface NameRule {
  readonly member: Members.Member;
  readonly manifest: string;
  readonly members: ReadonlyArray<Members.Member>;
  readonly settings: Settings.Settings;
}

/**
 * That a package is named outside the scope its visibility gives it. The
 * setting is the single source of truth: moving a package into its scope is a
 * rename, by hand. It names the new name only when that one can be used.
 */
const outsideScope = ({ manifest, ...options }: NameRule): ReadonlyArray<Findings.Reported> => {
  const { name } = options.member.manifest;
  if (name === undefined) return [];
  const { visibility, key, scope, own, renamed, availability } = nameInScope({ ...options, name });
  if (Option.contains(own, scope)) return [];
  const subject = `${visibility} package ${name}`;
  const rename = {
    invalid: `a name in ${scope}, such as ${scope}/my-package`,
    taken: `a name in ${scope}, other than ${renamed}, which is taken`,
    free: renamed,
  }[availability];
  const setting = Settings.asWritten({ key, value: scope });
  return [
    {
      location: manifest,
      problem: Option.match(own, {
        onNone: () => `${subject} has no scope, but ${setting} sets one`,
        onSome: (other) => `${subject} has scope ${other}, which does not match ${setting}`,
      }),
      fix: Findings.manual(`rename it to ${rename}`),
    },
  ];
};

/**
 * That a package's folder isn't named as the package is, less its scope, as `create` names
 * it. Which of the two is right is a person's to say, of those that can be renamed: the
 * folder only when the package can keep its name and no other package is there.
 */
const otherFolder = ({ manifest, ...options }: NameRule): ReadonlyArray<Findings.Reported> => {
  const { member, members } = options;
  const { name } = member.manifest;
  if (name === undefined) return [];
  const { unscoped, availability } = nameInScope({ ...options, name });
  const names = member.dir.relative.split("/");
  const folder = names.at(-1) ?? "";
  if (unscoped === folder) return [];
  const moved = [...names.slice(0, -1), unscoped].join("/");
  const canMove = availability === "free" && !members.some(({ dir }) => dir.relative === moved);
  const fixes = [
    ...(canMove ? [`rename the folder to ${unscoped}`] : []),
    ...(UNSCOPED_NAME.test(folder) ? ["rename the package to match its folder"] : []),
  ];
  return [
    {
      location: manifest,
      problem: `is named ${name}, but its folder is named ${folder}`,
      fix: Findings.manual(
        fixes.length === 0 ? "rename both to one name that npm takes" : fixes.join(", or "),
      ),
    },
  ];
};

/**
 * That a member's name is also another's, wherever each is: pnpm links one of
 * them without a warning, so which one a dependency gets is left to chance.
 */
const sharedName = (options: {
  readonly member: Members.Member;
  readonly manifest: string;
  readonly members: ReadonlyArray<Members.Member>;
}): ReadonlyArray<Findings.Reported> => {
  const { member, manifest, members } = options;
  const { name } = member.manifest;
  if (name === undefined) return [];
  const others = members
    .filter((other) => other.dir.absolute !== member.dir.absolute && other.manifest.name === name)
    .map(({ dir, kind }) => (kind === "root" ? "the root" : dir.relative));
  return others.length === 0
    ? []
    : [
        {
          location: manifest,
          problem: `shares the name ${name} with ${others.join(" and ")}`,
          fix: Findings.manual("rename all but one of them"),
        },
      ];
};

/** Each Repo dependency a member has on an app, which nothing may depend on. */
const dependenciesOnApps = (options: {
  readonly member: Members.Member;
  readonly manifest: string;
  readonly byName: ReadonlyMap<string, Members.Member>;
  /** Those of `byName` an entry may name: all but the apps. */
  readonly dependable: ReadonlyMap<string, Members.Member>;
}): ReadonlyArray<Findings.Reported> => {
  const { member, manifest, byName, dependable } = options;
  return PackageJson.repoDependencies(member.manifest)
    .filter(({ name }) => byName.has(name) && !dependable.has(name))
    .map(({ field, name }) => ({
      location: manifest,
      problem: `${field} has ${name}, an app, which nothing may depend on`,
      fix: Findings.manual("move what it uses into a package under packages/, and depend on that"),
    }));
};

/**
 * The rules of an app: it is private and has no `exports`, each a person's to
 * mend, and one with a `src/` folder has a `#src/*` import for its tests. One it
 * has already stays, since an app's may lead to files a package's doesn't, such
 * as `.tsx` ones.
 */
const appRules = Effect.fnUntraced(function* (options: {
  readonly member: Members.Member;
  readonly manifest: string;
}) {
  const { member, manifest } = options;
  const findings = yield* Findings.Findings;
  const draft = yield* Draft.Draft;
  const path = yield* Path.Path;
  if (!Packages.isPrivate(member)) {
    yield* findings.report({
      location: manifest,
      problem: "an app isn't private",
      fix: Findings.manual('set "private": true, since an app is deployed, never published'),
    });
  }
  if (member.manifest.exports !== undefined) {
    yield* findings.report({
      location: manifest,
      problem: "an app has exports, but nothing may depend on an app",
      fix: Findings.manual(
        "move what others import into a package under packages/, and delete exports",
      ),
    });
  }
  if (
    !SourceImports.hasSourceImports(member.manifest) &&
    (yield* draft.exists(path.join(member.dir.absolute, "src")))
  ) {
    yield* addSourceImports(manifest);
  }
});

/** The file a Repo's license is in, at its root and in each public package. */
const LICENSE = "LICENSE";

/**
 * The license of a public package: the `LICENSE` and the manifest's `license`
 * field the Repo's root has, copied in. What the root lacks, it isn't asked.
 */
const licenseRules = Effect.fnUntraced(function* (options: {
  readonly member: Members.Member;
  readonly manifest: string;
  readonly root: string;
}) {
  const { member, manifest, root } = options;
  const draft = yield* Draft.Draft;
  const path = yield* Path.Path;
  const rootLicense = path.join(root, LICENSE);
  if (yield* draft.exists(rootLicense)) {
    yield* Findings.keepFile({
      path: path.join(member.dir.absolute, LICENSE),
      contents: yield* draft.readFileString(rootLicense),
      missing: "a public package has no LICENSE, which the Repo's root has",
      different: "the LICENSE isn't the Repo root's",
    });
  }
  const { license } = (yield* PackageJson.read(path.join(root, "package.json"))).manifest;
  if (typeof license === "string") {
    yield* fixFields({
      manifest,
      rules: [["the license field isn't the Repo root's", (fields) => ({ ...fields, license })]],
    });
  }
});

/** Fixes a manifest whose `exports` open an `internal/` folder, the root's or a source folder's. */
const blockInternals = Effect.fnUntraced(function* (options: {
  readonly member: Members.Member;
  readonly manifest: string;
}) {
  const { member, manifest } = options;
  const findings = yield* Findings.Findings;
  const blocks = yield* InternalExports.sourceFolderBlocks(member.dir.absolute);
  yield* findings.fix(
    'exports "./*" opens internal modules',
    PackageJson.edit(manifest, (json) => InternalExports.withInternalsBlocked({ json, blocks })),
  );
});

/** Fixes a manifest whose tests can't import its modules as `#src/*`. */
const addSourceImports = (manifest: string) =>
  Effect.flatMap(Findings.Findings, (findings) =>
    findings.fix(
      "tests can't import its modules as #src/*",
      PackageJson.edit(manifest, SourceImports.withSourceImports),
    ),
  );

/**
 * Fixes the fields of the manifest at `manifest`, one Finding for each rule
 * whose edit changes it, in order.
 */
const fixFields = Effect.fnUntraced(function* (options: {
  readonly manifest: string;
  readonly rules: ReadonlyArray<
    readonly [problem: string, edit: (json: Schema.JsonObject) => Schema.JsonObject]
  >;
}) {
  const findings = yield* Findings.Findings;
  for (const [problem, edit] of options.rules) {
    yield* findings.fix(problem, PackageJson.edit(options.manifest, edit));
  }
});

/**
 * The rules of a public CLI: its manifest's fields, a Finding for each rule,
 * CliKit among its devDependencies, since its Vite config takes its Pack
 * options from `@camocado/clikit/pack`, the stub its bins run, as rk writes it,
 * and a Vite config, which rk writes only when it has none. It has no build
 * config or build references, and may depend on a private package, as a
 * devDependency, since it bundles it.
 */
const cliRules = Effect.fnUntraced(function* (options: {
  readonly member: Members.Member;
  readonly manifest: string;
  readonly members: ReadonlyArray<Members.Member>;
}) {
  const { member, manifest, members } = options;
  const draft = yield* Draft.Draft;
  const findings = yield* Findings.Findings;
  const path = yield* Path.Path;
  const templates = yield* Templates.Templates;
  const fields = [
    ["bin doesn't run the CLI's stub in bin/", CliBuild.withStubBins],
    [
      "exports don't lead ./package.json to the manifest, all a CLI exports",
      CliBuild.withManifestExportOnly,
    ],
    [
      "a CLI has runtime dependencies, which its bundle holds instead",
      CliBuild.withoutRuntimeDependencies,
    ],
  ] as const;
  yield* fixFields({ manifest, rules: fields });
  yield* findings.fix(
    `a CLI doesn't list ${CliBuild.CLIKIT}, whose Pack options its Vite config builds with`,
    PackageJson.edit(manifest, CliBuild.withClikit(CliBuild.clikitSpecifier(members))),
  );
  const build = [
    ["build or dev script doesn't run Vite+ Pack", CliBuild.withBuildScript],
    [
      "files don't hold the stub, the bundle, its map, src/ and its third-party notices",
      CliBuild.withFiles,
    ],
    [
      "publishConfig swaps what a CLI runs, or misses repokit's defaults",
      CliBuild.withCliPublishConfig,
    ],
  ] as const;
  yield* fixFields({ manifest, rules: build });
  yield* addSourceImports(manifest);

  if (member.hasBuildConfig) {
    yield* findings.report({
      location: path.join(member.dir.absolute, BuildConfig.BUILD_CONFIG),
      problem: "a CLI has a compiler build config, which Pack doesn't read",
      fix: Findings.manual("delete it"),
    });
  }
  yield* Findings.keepFile({
    path: path.join(member.dir.absolute, CliBuild.STUB),
    contents: yield* templates.build(CliBuild.STUB_TEMPLATE),
    missing: "a CLI has no stub for its bins to run",
    different: "the stub isn't the one rk writes",
  });
  // The Vite config is the package's: written once, then never read or rewritten.
  if (!(yield* ViteConfigs.hasConfig(member.dir.absolute))) {
    const text = yield* templates.build(ViteConfigs.FILE);
    yield* findings.fix(
      "a CLI has no Vite config",
      draft.writeFileString(path.join(member.dir.absolute, ViteConfigs.FILE), text),
    );
  }
});

/**
 * Whether a member has a compiler build for another to reference: a public
 * Library's, which these rules write under `packages/`, and a person elsewhere.
 * Pack builds a CLI, from no build config.
 */
const buildsWithCompiler = (member: Members.Member) =>
  !Packages.isPrivate(member) &&
  Packages.kindOf(member) === "library" &&
  (Workspaces.isUnderManaged(member.dir.relative) || member.hasBuildConfig);

/**
 * The rules of a public Library: `exports` that lead to its build in `dist/`,
 * with no `publishConfig` swap, repokit's defaults, no private package in a
 * field its consumers install, and a compiler build that references each
 * public Library it builds against.
 *
 * Their order matters. Internals are blocked while `exports` still name
 * `src/`, before they lead to `dist/`, and the defaults may add the `exports`
 * that call for source imports.
 */
const libraryRules = Effect.fnUntraced(function* (options: {
  readonly member: Members.Member;
  readonly manifest: string;
  readonly byName: ReadonlyMap<string, Members.Member>;
  readonly publicManifest: Schema.JsonObject;
}) {
  const { member, manifest, byName, publicManifest } = options;
  const findings = yield* Findings.Findings;
  const draft = yield* Draft.Draft;
  const path = yield* Path.Path;
  yield* blockInternals({ member, manifest });
  const rules = [
    ["exports lead to src/, not to the build in dist/", PublishFields.withExportsInDist],
    [
      "publishConfig swaps what a Library runs, which runs here as on npm",
      PublishFields.withoutPublishSwap,
    ],
    [
      "fields don't match repokit's defaults for a public Library",
      (json: Schema.JsonObject) => PublishFields.withDefaults({ json, fragment: publicManifest }),
    ],
  ] as const;
  yield* fixFields({ manifest, rules });
  yield* addSourceImports(manifest);

  const inRepoDeps = Dependencies.builtAgainst({ manifest: member.manifest, byName });
  for (const { name, dependency } of inRepoDeps) {
    if (Packages.isPrivate(dependency)) {
      yield* findings.report({
        location: manifest,
        problem: `depends on private package ${name}`,
        fix: Findings.manual(`make ${name} public, or drop the dependency`),
      });
    }
  }
  // Written into the file, so relative to the package and with `/` on every platform.
  const references = yield* Effect.forEach(
    inRepoDeps.filter(({ dependency }) => buildsWithCompiler(dependency)),
    ({ dependency }) =>
      Paths.toPosix(
        path.join(
          path.relative(member.dir.absolute, dependency.dir.absolute),
          BuildConfig.BUILD_CONFIG,
        ),
      ),
    { concurrency: 1 },
  );
  const buildConfig = path.join(member.dir.absolute, BuildConfig.BUILD_CONFIG);
  const setReferences = TsConfig.setReferences(buildConfig, references.toSorted());
  const unreadable = (problem: string) =>
    findings.report({ location: buildConfig, problem, fix: Findings.unknown });
  const keepBuildConfig = member.hasBuildConfig
    ? Effect.gen(function* () {
        yield* findings.fix(
          "build config doesn't emit JavaScript with external source maps",
          TsConfig.edit(buildConfig, BuildConfig.withLibraryEmit),
        );
        yield* findings.fix("build references don't match its dependencies", setReferences);
      })
    : findings.fix(
        "public package has no build config",
        // With its references already, so one that is missing is one Finding.
        Effect.andThen(
          draft.writeFileString(buildConfig, Fragments.buildConfigText),
          setReferences,
        ),
      );
  yield* keepBuildConfig.pipe(
    // One that can't be read is a person's to mend, and no reason to stop checking the rest.
    Effect.catchTags({
      InvalidJson: ({ problem }) => unreadable(problem),
      InvalidTsConfig: ({ issue }) => unreadable(issue),
    }),
  );
});

/** Which packages a run of the rules holds to them: every one, unless `alone`. */
type RulesOptions =
  | { readonly created?: never; readonly alone?: never }
  | {
      /** A package this run created, absolute, which the Repo doesn't list yet. */
      readonly created: string;
      /** Whether only that one is held to them. */
      readonly alone?: boolean;
    };

/**
 * The rules every package is held to, run on each in turn: a public one's by
 * its kind, and an app's of its own.
 */
const runRules = Effect.fnUntraced(function* (options: RulesOptions = {}) {
  const { at } = yield* Members.Members;
  const { root, members: listed } = yield* Packages.current;
  const { created, alone = false } = options;
  const members =
    created === undefined || listed.some(({ dir }) => dir.absolute === created)
      ? listed
      : [...listed, yield* at(created)];
  const byName = new Map(
    members.flatMap((member) =>
      member.manifest.name === undefined ? [] : [[member.manifest.name, member] as const],
    ),
  );
  const settings = yield* Settings.Current;
  const publicManifest = Fragments.publicManifest(settings.tsCompiler);
  /** What a package may depend on. A dependency on an app is reported as that, and as nothing else. */
  const dependable = new Map([...byName].filter(([, member]) => !Packages.isApp(member)));
  /** The rules of a package under `packages/`. */
  const packageRules = Effect.fnUntraced(function* (options: {
    readonly member: Members.Member;
    readonly manifest: string;
  }) {
    const { member, manifest } = options;
    yield* Findings.reportAll(bothKinds({ member, manifest }));
    yield* Findings.reportAll(outsideScope({ member, manifest, members, settings }));
    yield* Findings.reportAll(otherFolder({ member, manifest, members, settings }));
    if (Packages.isPrivate(member)) {
      yield* privateLeftovers({ member, manifest });
      yield* blockInternals({ member, manifest });
      // One without exports, such as a folder of docs, has no modules to reach.
      if (member.manifest.exports !== undefined) {
        yield* addSourceImports(manifest);
      }
      return;
    }
    yield* Packages.kindOf(member) === "cli"
      ? cliRules({ member, manifest, members })
      : libraryRules({ member, manifest, byName: dependable, publicManifest });
    yield* licenseRules({ member, manifest, root });
  });
  const held = alone ? members.filter(({ dir }) => dir.absolute === created) : members;
  yield* Effect.forEach(
    held,
    (member) =>
      Effect.gen(function* () {
        const manifest = yield* Packages.manifestPath(member);
        yield* Findings.reportAll(sharedName({ member, manifest, members }));
        yield* Findings.reportAll(dependenciesOnApps({ member, manifest, byName, dependable }));
        if (Packages.isApp(member)) {
          return yield* appRules({ member, manifest });
        }
        const isManaged = Workspaces.isUnderManaged(member.dir.relative);
        // A package anywhere else has no rule but these: a name of its own, and no dependency on an app.
        if (isManaged || member.kind === "root") {
          yield* Findings.reportAll(
            unresolvedWorkspaceDependencies({ member, manifest, byName, dependable }),
          );
        }
        if (isManaged) {
          yield* packageRules({ member, manifest });
        }
      }),
    { concurrency: 1, discard: true },
  );
});

/** What an install reads of the Repo's packages: what each depends on, and the commands it links. */
const linksOf = ({ members }: Packages.Current) =>
  JSON.stringify(members.map(({ manifest }) => [PackageJson.dependencies(manifest), manifest.bin]));

/**
 * Applies what the rules fix, for a planner to end with. Their Findings go
 * unread: each planner already refuses what would need a decision.
 */
export const sync = (options: RulesOptions = {}) =>
  runRules(options).pipe(Effect.provideServiceEffect(Findings.Findings, Findings.make));

/**
 * What `check` covered.
 */
export interface Checked {
  /** How many managed packages the Repo has: those under `packages/`. */
  readonly packages: number;
  /** Whether a fix changes what a package depends on or its commands, which only an install links. */
  readonly relinks: boolean;
}

/**
 * Checks the manifest and build config of every package under `packages/`
 * against the Repo: fixes what can be derived, in the Draft, and reports the
 * rest, all through `Findings`. An app, a package under `apps/`, has rules of
 * its own. No package, wherever it is, may depend on an
 * app or share another's name, the root's included. The workspace file's `peers`
 * catalog allows each version its other catalogs have, and a Repo that tests
 * with `@effect/vitest` under Vite+ overrides `vite` with its core. No packages
 * depend on each other in a cycle, which stops builds.
 *
 * **Details**
 *
 * A package with `exports` has the `#src/*` import its tests use, and one that
 * exports `./*` blocks `./internal/*` and each source folder's `internal/`. A
 * public Library's `exports` lead to its build in `dist/`, with no
 * `publishConfig` swap, and it carries repokit's defaults and a compiler build
 * config with references to the public Libraries it builds against. A public CLI
 * lists CliKit, whose Pack options it builds with, and has the stub its bins
 * run. What needs a decision, such as a private package that still carries
 * publish fields, is reported.
 *
 * An app is private and has no `exports`, and no package, wherever it is,
 * depends on one. One with a `src/` folder has the `#src/*` import.
 */
export const check = Effect.fn("PackageRules.check")(function* () {
  yield* Catalogs.checkPeers;
  yield* ViteOverride.check;
  const before = yield* Packages.current;
  yield* runRules();
  const current = yield* Packages.current;
  // After the rules, whose fixes can add a dependency.
  yield* RepoDependencies.checkCycles(current);
  return {
    packages: Packages.managed(current).among.length,
    relinks: linksOf(before) !== linksOf(current),
  } satisfies Checked;
});
