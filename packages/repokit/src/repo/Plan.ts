/**
 * The core of every package operation.
 *
 * A planner reads the Repo through `Members` and holds what carries the
 * operation out in CliKit's Draft, for its command to commit. What it returns
 * is what it decided, such as the new package's name. Every refusal happens
 * before it holds anything, so a commit only fails when the disk or a tool does.
 *
 * Each ends by writing what `check` would, so it leaves nothing for a check to
 * fix; `create` of a private package does so in that package alone.
 *
 * Paths are absolute inside, under the Repo's real root, and relative only
 * at the edges: in text written into config files (relative, with `/`), and in
 * messages shown to people (relative to the root). Planners take the platform's
 * `Path` service from context, the same one the disk work uses.
 */
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Draft from "@camocado/clikit/Draft";
import * as Findings from "@camocado/clikit/Findings";
import * as DependencyGraph from "@camocado/clikit/repo/DependencyGraph";
import * as PackageJson from "@camocado/clikit/repo/PackageJson";
import * as TsConfig from "@camocado/clikit/repo/TsConfig";
import * as Members from "./Members.ts";
import * as Rename from "./internal/rename.ts";
import type * as Model from "./Model.ts";
import * as RepoError from "./RepoError.ts";
import * as Settings from "./Settings.ts";
import * as Workspaces from "./Workspaces.ts";
import * as BuildConfig from "./internal/buildConfig.ts";
import * as Catalogs from "./internal/catalogs.ts";
import * as CliBuild from "./internal/cliBuild.ts";
import * as Dependencies from "./internal/dependencies.ts";
import * as Fragments from "./internal/fragments.ts";
import * as InternalExports from "./internal/internalExports.ts";
import * as NewPackage from "./internal/newPackage.ts";
import * as Packages from "./Packages.ts";
import * as PublishFields from "./internal/publishFields.ts";
import * as RepoDependencies from "./internal/repoDependencies.ts";
import * as SourceImports from "./internal/sourceImports.ts";
import * as Starters from "./Starters.ts";
import * as ViteConfigs from "./internal/viteConfigs.ts";
import * as ViteOverride from "./internal/viteOverride.ts";
import repokitManifest from "../../package.json" with { type: "json" };

/**
 * A tool that runs once a command's changes are written, as the operator would type it.
 */
export const Tool = Schema.Literals(["vp install", "vp fmt"]);
/**
 * A tool that runs once a command's changes are written, as the operator would type it.
 */
export type Tool = typeof Tool.Type;

/**
 * The package a command creates or removes, as Results report it too.
 */
export const PackageTarget = Schema.Struct({
  /** The package's name, scope included. */
  packageName: Schema.String,
  /** Absolute. */
  packagePath: Schema.String,
});
/**
 * The package a command creates or removes, as Results report it too.
 */
export interface PackageTarget extends Schema.Schema.Type<typeof PackageTarget> {}

/**
 * What `create` decided: the package it creates.
 */
export interface Create extends PackageTarget {}

/**
 * What `makePublic` decided: the package's name before and after the rename.
 */
export interface MakePublic {
  /** The package's name before, in the private scope. */
  readonly from: string;
  /** The package's name after, in the public scope. */
  readonly to: string;
}

/**
 * What `remove` decided: the package it removes.
 */
export interface Remove extends PackageTarget {
  /** A public package may also be on npm, which removing it here leaves untouched. */
  readonly wasPublic: boolean;
  /** Whether the root listed it to link its command, an entry that goes with it. */
  readonly unlinked: boolean;
}

const dependentsOf = ({ members, path }: Packages.Current, name: string) =>
  DependencyGraph.dependents(DependencyGraph.make(members), name).map((dependent) => ({
    path: Packages.manifestPath({ path, member: dependent.package }),
    field: dependent.dependency.field,
  }));

/** Files and fields a private package may need a person to remove. */
const privateLeftovers = (
  member: Members.Member,
  path: Path.Path,
): ReadonlyArray<Findings.Reported> => {
  const leftovers: Array<Findings.Reported> = [];
  const fix = Findings.manual("delete it, or make the package public");
  if (member.hasBuildConfig) {
    leftovers.push({
      location: path.join(member.dir, BuildConfig.BUILD_CONFIG),
      problem: "private package has a build config",
      fix,
    });
  }
  if (member.manifest.publishConfig !== undefined) {
    leftovers.push({
      location: Packages.manifestPath({ path, member }),
      problem: "private package has publishConfig",
      fix,
    });
  }
  return leftovers;
};

/**
 * Each `workspace:` dependency whose name no member has, which pnpm would
 * refuse at the next install. A member of the same unscoped name is the likely fix.
 */
const unresolvedWorkspaceDependencies = (options: {
  readonly member: Members.Member;
  readonly byName: ReadonlyMap<string, Members.Member>;
  /** Those of `byName` an entry may name: all but the apps. */
  readonly dependable: ReadonlyMap<string, Members.Member>;
  readonly path: Path.Path;
}): ReadonlyArray<Findings.Reported> => {
  const { member, byName, dependable, path } = options;
  return Dependencies.workspaceEntries(member.manifest)
    .filter(({ name }) => !byName.has(name))
    .map(({ field, name, specifier }) => {
      const candidates = [...dependable.keys()].filter(
        (candidate) =>
          candidate !== name &&
          Packages.splitName(candidate).unscoped === Packages.splitName(name).unscoped,
      );
      const advice =
        candidates.length === 0
          ? "rename it or remove it"
          : `did you mean ${candidates.sort().join(" or ")}?`;
      return {
        location: Packages.manifestPath({ path, member }),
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
  if (member.json["bin"] === undefined || Packages.kindOf(member) === "cli") return [];
  const others = Packages.otherExports(member);
  const imports =
    others.length === 0
      ? "no exports, so every file can be imported"
      : `exports more than ./package.json (${others.join(", ")})`;
  return [
    {
      location: manifest,
      problem: `has a bin (${Packages.binNames(member).join(", ")}) and ${imports}, but a package is a CLI or a Library`,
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
  const { scope: own, unscoped } = Packages.splitName(name);
  const renamed = `${scope}/${unscoped}`;
  const availability = !UNSCOPED_NAME.test(unscoped)
    ? ("invalid" as const)
    : members.some((other) => other.dir !== member.dir && other.manifest.name === renamed)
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
  if (own === scope) return [];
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
      problem:
        own !== undefined
          ? `${subject} has scope ${own}, which does not match ${setting}`
          : `${subject} has no scope, but ${setting} sets one`,
      fix: Findings.manual(`rename it to ${rename}`),
    },
  ];
};

/**
 * That a package's folder isn't named as the package is, less its scope, as `create` names
 * it. Which of the two is right is a person's to say, of those that can be renamed: the
 * folder only when the package can keep its name and no other package is there.
 */
const otherFolder = ({
  manifest,
  path,
  ...options
}: NameRule & { readonly path: Path.Path }): ReadonlyArray<Findings.Reported> => {
  const { member, members } = options;
  const { name } = member.manifest;
  if (name === undefined) return [];
  const { unscoped, availability } = nameInScope({ ...options, name });
  const folder = path.basename(member.dir);
  if (unscoped === folder) return [];
  const moved = path.join(path.dirname(member.dir), unscoped);
  const canMove = availability === "free" && !members.some(({ dir }) => dir === moved);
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
  readonly root: string;
  readonly path: Path.Path;
}): ReadonlyArray<Findings.Reported> => {
  const { member, manifest, members, root, path } = options;
  const { name } = member.manifest;
  if (name === undefined) return [];
  const others = members
    .filter((other) => other.dir !== member.dir && other.manifest.name === name)
    .map(({ dir, kind }) =>
      kind === "root"
        ? "the root"
        : BuildConfig.toPosix({ path, relative: path.relative(root, dir) }),
    );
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
  return Dependencies.workspaceEntries(member.manifest)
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
  if ("exports" in member.json) {
    yield* findings.report({
      location: manifest,
      problem: "an app has exports, but nothing may depend on an app",
      fix: Findings.manual(
        "move what others import into a package under packages/, and delete exports",
      ),
    });
  }
  if (
    !SourceImports.hasSourceImports(member.json) &&
    (yield* draft.exists(path.join(member.dir, "src")))
  ) {
    yield* addSourceImports(manifest);
  }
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
  const findings = yield* Findings.Findings;
  const { at } = yield* Members.Members;
  const { root, members: listed, path } = yield* Packages.current;
  const { created, alone = false } = options;
  const members =
    created === undefined || listed.some(({ dir }) => dir === created)
      ? listed
      : [...listed, yield* at(created)];
  const byName = new Map(
    members.flatMap((member) =>
      member.manifest.name === undefined ? [] : [[member.manifest.name, member] as const],
    ),
  );
  const settings = yield* Settings.Current;
  const publicManifest = Fragments.publicManifest(settings.tsCompiler);
  const isApp = (member: Members.Member) => Packages.isApp({ root, path, member });
  /** What a package may depend on. A dependency on an app is reported as that, and as nothing else. */
  const dependable = new Map([...byName].filter(([, member]) => !isApp(member)));
  /**
   * The rules of a package under `packages/`; gives whether a fix adds a
   * dependency, which only an install links.
   */
  const packageRules = Effect.fnUntraced(function* (options: {
    readonly member: Members.Member;
    readonly manifest: string;
  }) {
    const { member, manifest } = options;
    yield* Effect.forEach(bothKinds({ member, manifest }), findings.report, { concurrency: 1 });
    yield* Effect.forEach(outsideScope({ member, manifest, members, settings }), findings.report, {
      concurrency: 1,
    });
    yield* Effect.forEach(
      otherFolder({ member, manifest, members, settings, path }),
      findings.report,
      { concurrency: 1 },
    );
    if (Packages.isPrivate(member)) {
      yield* Effect.forEach(privateLeftovers(member, path), findings.report, { concurrency: 1 });
      yield* blockInternals({ member, manifest });
      // One without exports, such as a folder of docs, has no modules to reach.
      if ("exports" in member.json) {
        yield* addSourceImports(manifest);
      }
      return false;
    }
    const addsClikit =
      Packages.kindOf(member) === "cli"
        ? (yield* cliRules({ member, manifest, members })).addsClikit
        : yield* libraryRules({ member, manifest, byName: dependable, publicManifest }).pipe(
            Effect.as(false),
          );
    yield* licenseRules({ member, manifest, root });
    return addsClikit;
  });
  const held = alone ? members.filter(({ dir }) => dir === created) : members;
  const relinked = yield* Effect.forEach(
    held,
    (member) =>
      Effect.gen(function* () {
        const manifest = Packages.manifestPath({ path, member });
        yield* Effect.forEach(
          sharedName({ member, manifest, members, root, path }),
          findings.report,
          { concurrency: 1 },
        );
        yield* Effect.forEach(
          dependenciesOnApps({ member, manifest, byName, dependable }),
          findings.report,
          { concurrency: 1 },
        );
        if (isApp(member)) {
          yield* appRules({ member, manifest });
          return false;
        }
        const isManaged = Workspaces.isUnderManaged({ root, dir: member.dir, path });
        // A package anywhere else has no rule but these: a name of its own, and no dependency on an app.
        if (isManaged || member.kind === "root") {
          yield* Effect.forEach(
            unresolvedWorkspaceDependencies({ member, byName, dependable, path }),
            findings.report,
            { concurrency: 1 },
          );
        }
        return isManaged ? yield* packageRules({ member, manifest }) : false;
      }),
    { concurrency: 1 },
  );
  return { relinks: relinked.some(Boolean) };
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
    yield* keepFile({
      file: path.join(member.dir, LICENSE),
      text: yield* draft.readFileString(rootLicense),
      missing: "a public package has no LICENSE, which the Repo's root has",
      different: "the LICENSE isn't the Repo root's",
    });
  }
  const { json } = yield* PackageJson.read(path.join(root, "package.json"));
  const license = json["license"];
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
  const blocks = yield* InternalExports.sourceFolderBlocks(member.dir);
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

/** The text of the build template `file`, which rk writes as it is, or nearly. */
const buildTemplate = Effect.fnUntraced(function* (file: string) {
  const draft = yield* Draft.Draft;
  const path = yield* Path.Path;
  const { templatesDir } = yield* Members.Members;
  return yield* draft.readFileString(path.join(templatesDir, "build", file));
});

/**
 * Writes `text` into `file` as a fix, whose Finding says whether it was
 * `missing` or `different`. A file that already holds it is left unwritten.
 */
const keepFile = Effect.fnUntraced(function* (options: {
  readonly file: string;
  readonly text: string;
  readonly missing: string;
  readonly different: string;
}) {
  const { file, text, missing, different } = options;
  const draft = yield* Draft.Draft;
  const findings = yield* Findings.Findings;
  if (!(yield* draft.exists(file))) {
    return yield* findings.fix(missing, draft.writeFileString(file, text));
  }
  if ((yield* draft.readFileString(file)) !== text) {
    yield* findings.fix(different, draft.writeFileString(file, text));
  }
});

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
 * devDependency, since it bundles it. Gives whether it adds CliKit, which
 * only an install links.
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
  const fields = [
    ["bin doesn't run the CLI's stub in bin/", CliBuild.withStubBins(Packages.binNames(member))],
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
  // Read once its runtime dependencies are devDependencies, so the fix and the install agree.
  const addsClikit = !CliBuild.listsClikit((yield* PackageJson.read(manifest)).json);
  yield* findings.fix(
    `a CLI doesn't list ${CliBuild.CLIKIT}, whose Pack options its Vite config builds with`,
    PackageJson.edit(manifest, CliBuild.withClikit(clikitSpecifier(members))),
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
      location: path.join(member.dir, BuildConfig.BUILD_CONFIG),
      problem: "a CLI has a compiler build config, which Pack doesn't read",
      fix: Findings.manual("delete it"),
    });
  }
  yield* keepFile({
    file: path.join(member.dir, CliBuild.STUB),
    text: yield* buildTemplate(CliBuild.STUB_TEMPLATE),
    missing: "a CLI has no stub for its bins to run",
    different: "the stub isn't the one rk writes",
  });
  // The Vite config is the package's: written once, then never read or rewritten.
  if (!(yield* ViteConfigs.hasConfig(member.dir))) {
    const text = yield* buildTemplate(ViteConfigs.FILE);
    yield* findings.fix(
      "a CLI has no Vite config",
      draft.writeFileString(path.join(member.dir, ViteConfigs.FILE), text),
    );
  }
  return { addsClikit };
});

/**
 * The specifier a CLI lists CliKit at: the Repo's own CliKit when it is a
 * package of the Repo, else rk's version, which every Public package shares
 * (ADR-0003), so the CliKit rk is built on.
 */
const clikitSpecifier = (members: ReadonlyArray<Members.Member>) =>
  members.some((member) => member.manifest.name === CliBuild.CLIKIT)
    ? RepoDependencies.specifierFor("devDependencies")
    : `^${repokitManifest.version}`;

/**
 * The rules of a public Library: `exports` that lead to its build in `dist/`,
 * with no `publishConfig` swap, repokit's defaults, no private package in a
 * field its consumers install, and a compiler build that references each
 * public package it builds against.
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

  const inRepoDeps = PackageJson.dependencies(
    member.manifest,
    Dependencies.BUILD_DEPENDENCY_FIELDS,
  ).flatMap(({ name }) => {
    const dependency = byName.get(name);
    return dependency === undefined ? [] : [{ name, dependency }];
  });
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
  const references = inRepoDeps
    .filter(({ dependency }) => !Packages.isPrivate(dependency))
    .map(({ dependency }) =>
      BuildConfig.toPosix({
        path,
        relative: path.join(path.relative(member.dir, dependency.dir), BuildConfig.BUILD_CONFIG),
      }),
    )
    .sort();
  const buildConfig = path.join(member.dir, BuildConfig.BUILD_CONFIG);
  const setReferences = TsConfig.setReferences(buildConfig, references);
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

/**
 * Applies what the rules fix, for a planner to end with. Their Findings go
 * unread: each planner already refuses what would need a decision.
 */
const sync = (options: RulesOptions = {}) =>
  runRules(options).pipe(Effect.provideServiceEffect(Findings.Findings, Findings.make));

/**
 * What `check` covered.
 */
export interface Checked {
  /** How many managed packages the Repo has: those under `packages/`. */
  readonly packages: number;
  /** Whether a fix adds a dependency, which only an install links. */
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
 * config with references to the public packages it builds against. A public CLI
 * lists CliKit, whose Pack options it builds with, and has the stub its bins
 * run. What needs a decision, such as a private package that still carries
 * publish fields, is reported.
 *
 * An app is private and has no `exports`, and no package, wherever it is,
 * depends on one. One with a `src/` folder has the `#src/*` import.
 */
export const check = Effect.fn("Plan.check")(function* () {
  yield* Catalogs.checkPeers;
  yield* ViteOverride.check;
  const { relinks } = yield* runRules();
  const current = yield* Packages.current;
  // After the rules, whose fixes can add a dependency.
  yield* RepoDependencies.checkCycles(current);
  return {
    packages: Packages.managed(current).among.length,
    relinks,
  } satisfies Checked;
});

/** The managed package a person named by its `package.json` name. */
const findManaged = Effect.fnUntraced(function* (repo: Packages.Current, input: Model.PackageRef) {
  return yield* Packages.find({ ...repo, ...Packages.managed(repo), input });
});

/** Refuse a member that would publish against an app or a private package. */
const ensurePublishable = (
  { members, root, path }: Packages.Current,
  member: Pick<Members.Member, "dir" | "manifest">,
) => {
  const byName = new Map(members.map((m) => [m.manifest.name, m]));
  const inRepo = PackageJson.dependencies(
    member.manifest,
    Dependencies.BUILD_DEPENDENCY_FIELDS,
  ).flatMap(({ name }) => {
    const dependency = byName.get(name);
    return dependency === undefined ? [] : [{ name, dependency }];
  });
  const apps = inRepo.filter(({ dependency }) =>
    Packages.isApp({ root, path, member: dependency }),
  );
  // First, since making an app public is no way out.
  if (apps.length > 0) {
    return Effect.fail(
      RepoError.DependsOnApp.make({ dir: member.dir, dependencies: apps.map(({ name }) => name) }),
    );
  }
  const privateDeps = inRepo
    .filter(({ dependency }) => Packages.isPrivate(dependency))
    .map(({ name }) => name);
  return privateDeps.length > 0
    ? Effect.fail(
        RepoError.DependsOnPrivate.make({
          dir: member.dir,
          dependencies: privateDeps,
        }),
      )
    : Effect.void;
};

/**
 * The step `pkg add --public` and `pkg make-public` share: drop `private` from
 * the member's manifest, then sync so it gains everything a public package
 * carries.
 */
const publish = Effect.fnUntraced(function* (dir: string) {
  const path = yield* Path.Path;
  yield* PackageJson.edit(path.join(dir, "package.json"), ({ private: _private, ...json }) => json);
  yield* sync({ created: dir });
});

/**
 * The input to `makePublic`.
 */
export interface MakePublicInput {
  /** The package's `package.json` name. */
  readonly name: Model.PackageRef;
}

/**
 * Plans making a package public.
 *
 * **Details**
 *
 * It renames the package into the Repo's public scope in every text file git
 * keeps, its manifest included, but for pnpm's lockfile and the skill folders,
 * then drops `private`, and syncs. It refuses a name no managed package has, a
 * package that is already public, one whose name has no scope, and one that
 * depends on an app or on private packages.
 */
export const makePublic = Effect.fn("Plan.makePublic")(function* (input: MakePublicInput) {
  const repo = yield* Packages.current;
  const { member: target } = yield* findManaged(repo, input.name);
  const dir = target.dir;
  if (!Packages.isPrivate(target)) {
    return yield* RepoError.RefusedAlreadyPublic.make({ dir: dir });
  }
  const { privateScope, publicScope } = yield* Settings.Current;
  // Found by its name, so this is it.
  const from: string = input.name;
  if (!Packages.isScoped(from)) {
    return yield* RepoError.NameWithoutScope.make({ packageName: from, privateScope });
  }
  yield* ensurePublishable(repo, target);
  const to = `${publicScope}/${Packages.splitName(from).unscoped}`;

  yield* Rename.inTextFiles({ from, to });
  yield* publish(dir);
  return { from, to } satisfies MakePublic;
});

/**
 * The input to `create`.
 */
export interface CreateInput {
  /** What the new package is. */
  readonly kind: Model.NewKind;
  /** The source and tests it starts with: the Starter for `kind`. */
  readonly starter: Starters.Starter;
  /** The folder to create it in, from the root, such as `packages`. */
  readonly folder: string;
  /** The new package's name: its directory in `folder`, and the scope it was given in, if any. */
  readonly name: Model.NewPackageName;
  /** Whether the new package is published to npm. */
  readonly visibility: Model.Visibility;
  /** Whether the root lists it in its devDependencies, so pnpm links its command. */
  readonly link: boolean;
}

/**
 * Plans a new package: its config and README, generated from its name, kind
 * and visibility, and the source and tests its kind starts with.
 *
 * **Details**
 *
 * Every file is written by itself, so a dry run lists each. The Starter's
 * placeholder names are replaced by the package's. The rules of `pkg check` then
 * write the fields they hold a package to: a private package's in the new
 * package alone, while a public one is named into the scope and published
 * exactly as `makePublic` would. It refuses a directory that is already there,
 * a name another package has, and one given in a scope other than the one its
 * visibility gives it. With `link`, the root's manifest lists it too.
 */
export const create = Effect.fn("Plan.create")(function* (input: CreateInput) {
  const { kind, starter, visibility, link } = input;
  const { name } = input.name;
  const draft = yield* Draft.Draft;
  const { root } = yield* Members.Members;
  const path = yield* Path.Path;
  const packagePath = path.join(root, input.folder, name);
  // A directory that is not a package in the Repo still blocks it.
  if (yield* draft.exists(packagePath)) {
    return yield* RepoError.AlreadyExists.make({ dir: packagePath });
  }
  const settings = yield* Settings.Current;
  const packageName = yield* Packages.fullName({ name: input.name, visibility, settings });
  // In another folder, where the directory is free: `check` reports a shared name.
  const { members } = yield* Packages.current;
  const taken = members.find(({ manifest }) => manifest.name === packageName);
  if (taken !== undefined) {
    return yield* RepoError.NameTaken.make({ packageName, dir: taken.dir });
  }

  if (link) {
    const rootMember = members.find(({ kind: member }) => member === "root");
    const fromNpm =
      rootMember === undefined
        ? undefined
        : npmEntryIn(
            RepoDependencies.entriesFor({ manifest: rootMember.manifest, name: packageName }),
          );
    if (fromNpm !== undefined) {
      return yield* RepoError.InstalledFromNpm.make({
        target: rootMember?.manifest.name ?? "the root",
        dependency: packageName,
        specifier: fromNpm.specifier,
        operation: "add",
      });
    }
  }

  const base = BuildConfig.toPosix({
    path,
    relative: path.relative(packagePath, path.join(root, "tsconfig.base.json")),
  });
  const manifest = NewPackage.manifest({
    name: packageName,
    kind,
    clikit: clikitSpecifier(members),
  });
  const files = [
    ["package.json", jsonText(manifest)],
    ["tsconfig.json", jsonText(NewPackage.tsConfig({ base, kind }))],
    ["README.md", NewPackage.readme(packageName)],
    ...Starters.filesFor({ starter, packageName, command: name }),
  ] as const;
  for (const [file, text] of files) {
    yield* draft.writeFileString(path.join(packagePath, file), text);
  }
  if (link) {
    yield* PackageJson.setDependency(path.join(root, "package.json"), {
      name: packageName,
      field: "devDependencies",
      specifier: RepoDependencies.specifierFor("devDependencies"),
    });
  }
  yield* visibility === "public"
    ? publish(packagePath)
    : sync({ created: packagePath, alone: true });
  return { packageName, packagePath } satisfies Create;
});

/** A new config file's text. */
const jsonText = (json: object) => `${JSON.stringify(json, null, 2)}\n`;

/**
 * The input to `remove`.
 */
export interface RemoveInput {
  /** The package's `package.json` name. */
  readonly name: Model.PackageRef;
}

/**
 * Whether the root's devDependencies list `target` as `create` does to link its
 * command: a CLI from the Repo, not a version from npm. Never repokit, which a
 * Repo lists to run `rk`.
 */
const linksIn = ({ members }: Packages.Current, target: Members.Member) => {
  const { name } = target.manifest;
  const root = members.find(({ kind }) => kind === "root");
  return (
    name !== undefined &&
    name !== repokitManifest.name &&
    Packages.kindOf(target) === "cli" &&
    root !== undefined &&
    RepoDependencies.entriesFor({ manifest: root.manifest, name }).some(
      ({ field, specifier }) =>
        field === "devDependencies" && Dependencies.isRepoSpecifier(specifier),
    )
  );
};

/**
 * Plans deleting a package, then syncing.
 *
 * **Details**
 *
 * It refuses a name no managed package has, and a package any member still
 * depends on, managed or not. The entry `create` adds to the root to link a
 * CLI's command goes with it.
 */
export const remove = Effect.fn("Plan.remove")(function* (input: RemoveInput) {
  const draft = yield* Draft.Draft;
  const repo = yield* Packages.current;
  const { member: target } = yield* findManaged(repo, input.name);
  const packagePath = target.dir;
  const packageName: string = input.name;
  const rootManifest = repo.path.join(repo.root, "package.json");
  const links = linksIn(repo, target);
  const dependents = dependentsOf(repo, packageName).filter(
    ({ path, field }) => !(links && path === rootManifest && field === "devDependencies"),
  );
  if (dependents.length > 0) {
    return yield* RepoError.HasDependents.make({ packageName, dependents });
  }

  yield* draft.remove(packagePath);
  if (links) {
    yield* PackageJson.removeDependency(rootManifest, packageName);
  }
  yield* sync();
  return {
    packageName,
    packagePath,
    wasPublic: !Packages.isPrivate(target),
    unlinked: links,
  } satisfies Remove;
});

/**
 * The field `addDependency` writes a Repo dependency into: there is no
 * optional one, since a package in the Repo is never missing.
 */
export type AddableField = Exclude<PackageJson.DependencyField, "optionalDependencies">;

/** The manifest was already as asked: nothing to do. */
const Unchanged = Schema.TaggedStruct("Unchanged", {});

/**
 * What `addDependency` does to the target's manifest, as Results report it too.
 */
export const AddChange = Schema.Union([
  /** The dependency is new to the target. */
  Schema.TaggedStruct("Added", { field: PackageJson.DependencyField }),
  /** The dependency moved to `to` from the other fields that listed it. */
  Schema.TaggedStruct("Moved", {
    /** The other fields that listed it. */
    from: Schema.NonEmptyArray(PackageJson.DependencyField),
    /** The field it is in now. */
    to: PackageJson.DependencyField,
  }),
  Unchanged,
]).pipe(Schema.toTaggedUnion("_tag"));
/**
 * What `addDependency` does to the target's manifest.
 */
export type AddChange = typeof AddChange.Type;

/**
 * What `removeDependency` does to the target's manifest, as Results report it too.
 */
export const RemoveChange = Schema.Union([
  /** The dependency is gone from every field that listed it. */
  Schema.TaggedStruct("Removed", { fields: Schema.NonEmptyArray(PackageJson.DependencyField) }),
  Unchanged,
]).pipe(Schema.toTaggedUnion("_tag"));
/**
 * What `removeDependency` does to the target's manifest.
 */
export type RemoveChange = typeof RemoveChange.Type;

/**
 * What both dependency planners say about the two parties: the package whose
 * manifest changes, and the dependency.
 */
export interface DependencyParties {
  /** The package whose manifest changes. */
  readonly target: PackageTarget;
  /** Whether the target is published to npm. */
  readonly targetVisibility: Model.Visibility;
  /** The dependency's name. */
  readonly dependency: string;
}

/**
 * What `addDependency` decided.
 */
export interface AddDependency extends DependencyParties {
  /** Whether the dependency is published to npm. */
  readonly dependencyVisibility: Model.Visibility;
  /** The field it is in now: the one asked for, or the target's default. */
  readonly field: AddableField;
  /** Whether the target's bundle holds it, as a public CLI's does: nobody installs it then. */
  readonly bundled: boolean;
  /** What changes in the target's manifest. */
  readonly change: AddChange;
}

/**
 * What `removeDependency` decided.
 */
export interface RemoveDependency extends DependencyParties {
  /** What changes in the target's manifest. */
  readonly change: RemoveChange;
}

/**
 * The input to `addDependency`.
 */
export interface AddDependencyInput {
  /** The managed package or app that gains the dependency. */
  readonly target: Model.PackageRef;
  /** The package it depends on, in any folder but `apps/`, with `exports` or `bin`. */
  readonly dependency: Model.PackageRef;
  /** The field to list it in, or `undefined` for the target's default. */
  readonly field: AddableField | undefined;
}

/** Whether a member is published. */
const visibilityOf = (options: Parameters<typeof Packages.isPublic>[0]): Model.Visibility =>
  Packages.isPublic(options) ? "public" : "private";

/** The entry from npm among `entries`, which neither planner touches. */
const npmEntryIn = (entries: ReturnType<typeof RepoDependencies.entriesFor>) =>
  entries.find(({ specifier }) => !Dependencies.isRepoSpecifier(specifier));

/** What both dependency planners say about the two parties. */
const partiesOf = (options: {
  readonly repo: Packages.Current;
  readonly target: RepoDependencies.Candidate;
  readonly dependency: string;
}) => ({
  target: { packageName: options.target.name, packagePath: options.target.member.dir },
  targetVisibility: visibilityOf({ ...options.repo, member: options.target.member }),
  dependency: options.dependency,
});

/**
 * Plans listing `dependency` as a Repo dependency of `target`, in `field`
 * alone, then syncing so build references follow.
 *
 * **Details**
 *
 * With no `field`, it goes in `dependencies`, or in a public CLI's
 * `devDependencies`: its bundle holds what it depends on, so syncing leaves it
 * no `dependencies`.
 *
 * The entry is written with `workspace:*`, or `workspace:^` in
 * `peerDependencies`, where an exact version would make the consumer match it
 * exactly. One the target lists in another
 * field moves to `field`. One already in `field`, and only there, holds
 * nothing. It refuses:
 *
 * - a target that isn't a managed package or an app, and a dependency that
 *   isn't a package in the Repo, with `UnknownPackage`;
 * - a package depending on itself, with `SelfDependency`;
 * - an app as the dependency, with `AppDependency`;
 * - a dependency with neither `exports` nor `bin`, with `NothingToUse`;
 * - a dependency the target installs from npm, with `InstalledFromNpm`;
 * - a public target and a private dependency in a field its consumers install,
 *   with `PrivateDependency`;
 * - a cycle through `dependencies`, `devDependencies` and `peerDependencies`,
 *   whichever `field` is, with `DependencyCycle`.
 */
export const addDependency = Effect.fn("Plan.addDependency")(function* (input: AddDependencyInput) {
  const repo = yield* Packages.current;
  const target = yield* RepoDependencies.find({
    ...repo,
    side: "target",
    name: input.target,
  });
  // First, so a package with nothing to use is told this, not to add `exports` and try again.
  if (input.dependency === target.name) {
    return yield* RepoError.SelfDependency.make({ packageName: target.name });
  }
  const dependency = yield* RepoDependencies.find({
    ...repo,
    side: "dependency",
    name: input.dependency,
  });
  // Before `exports` and `bin` are looked for, which wouldn't make an app one.
  if (Packages.isApp({ ...repo, member: dependency.member })) {
    return yield* RepoError.AppDependency.make({ packageName: dependency.name });
  }
  if (!RepoDependencies.isUsable(dependency.member)) {
    return yield* RepoError.NothingToUse.make({ packageName: dependency.name });
  }
  const entries = RepoDependencies.entriesFor({
    manifest: target.member.manifest,
    name: dependency.name,
  });
  const npmEntry = npmEntryIn(entries);
  if (npmEntry !== undefined) {
    return yield* RepoError.InstalledFromNpm.make({
      target: target.name,
      dependency: dependency.name,
      specifier: npmEntry.specifier,
      operation: "add",
    });
  }
  const targetMember = { ...repo, member: target.member };
  const field = input.field ?? RepoDependencies.defaultFieldOf(targetMember);
  const parties = {
    ...partiesOf({ repo, target, dependency: dependency.name }),
    dependencyVisibility: visibilityOf({ ...repo, member: dependency.member }),
    field,
    bundled: field === "devDependencies" && Packages.isPublicCli(targetMember),
  };
  if (entries.length === 1 && entries[0]?.field === field) {
    return { ...parties, change: AddChange.cases.Unchanged.make({}) } satisfies AddDependency;
  }
  if (
    Dependencies.BUILD_DEPENDENCY_FIELDS.includes(field) &&
    parties.targetVisibility === "public" &&
    parties.dependencyVisibility === "private"
  ) {
    return yield* RepoError.PrivateDependency.make({
      target: target.name,
      dependency: dependency.name,
    });
  }
  const cycle = RepoDependencies.cycleThrough({
    members: repo.members,
    target: target.name,
    dependency: dependency.name,
  });
  if (cycle !== undefined) {
    return yield* RepoError.DependencyCycle.make({ cycle });
  }

  yield* PackageJson.setDependency(
    Packages.manifestPath({ path: repo.path, member: target.member }),
    { name: dependency.name, field, specifier: RepoDependencies.specifierFor(field) },
  );
  yield* sync();
  const [first, ...rest] = entries.map((entry) => entry.field).filter((other) => other !== field);
  return {
    ...parties,
    change:
      first === undefined
        ? AddChange.cases.Added.make({ field })
        : AddChange.cases.Moved.make({ from: [first, ...rest], to: field }),
  } satisfies AddDependency;
});

/**
 * The input to `removeDependency`.
 */
export interface RemoveDependencyInput {
  /** The managed package or app that loses the dependency. */
  readonly target: Model.PackageRef;
  /** The dependency's name, which no package in the Repo need have. */
  readonly dependency: Model.PackageRef;
}

/**
 * Plans removing `dependency` from every field of `target` that lists it as a
 * Repo dependency, then syncing so build references follow.
 *
 * **Details**
 *
 * Only the target is looked up: a dependency on a name no package in the Repo
 * has is removed like any other, which is how to act on the `check` finding
 * for one. One the target doesn't list holds nothing. It refuses a target that
 * isn't a managed package or an app, with `UnknownPackage`, and a dependency
 * the target installs from npm, with `InstalledFromNpm`.
 */
export const removeDependency = Effect.fn("Plan.removeDependency")(function* (
  input: RemoveDependencyInput,
) {
  const repo = yield* Packages.current;
  const target = yield* RepoDependencies.find({
    ...repo,
    side: "target",
    name: input.target,
  });
  const dependencyName: string = input.dependency;
  const entries = RepoDependencies.entriesFor({
    manifest: target.member.manifest,
    name: dependencyName,
  });
  const npmEntry = npmEntryIn(entries);
  if (npmEntry !== undefined) {
    return yield* RepoError.InstalledFromNpm.make({
      target: target.name,
      dependency: dependencyName,
      specifier: npmEntry.specifier,
      operation: "rm",
    });
  }
  const parties = partiesOf({ repo, target, dependency: dependencyName });
  const [first, ...rest] = entries.map((entry) => entry.field);
  if (first === undefined) {
    return {
      ...parties,
      change: RemoveChange.cases.Unchanged.make({}),
    } satisfies RemoveDependency;
  }
  yield* PackageJson.removeDependency(
    Packages.manifestPath({ path: repo.path, member: target.member }),
    dependencyName,
  );
  yield* sync();
  return {
    ...parties,
    change: RemoveChange.cases.Removed.make({ fields: [first, ...rest] }),
  } satisfies RemoveDependency;
});
