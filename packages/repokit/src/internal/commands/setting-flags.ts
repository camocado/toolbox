/**
 * The flag of each setting, declared once for the commands that take them.
 */
import { Flag } from "effect/cli";

/**
 * A flag for each setting, by its key, `whenOmitted` ending each description
 * with what the command does without it.
 *
 * @internal
 */
export const make = (whenOmitted: string) => {
  const flag = (options: {
    readonly name: string;
    readonly metavar: string;
    readonly description: string;
  }) =>
    Flag.String(options.name).pipe(
      Flag.withMetavar(options.metavar),
      Flag.withDescription(`${options.description} (${whenOmitted})`),
      Flag.optional,
    );
  return {
    privateScope: flag({
      name: "private-scope",
      metavar: "scope",
      description: "Scope private packages are named under",
    }),
    publicScope: flag({
      name: "public-scope",
      metavar: "scope",
      description: "Scope public packages publish under",
    }),
    workspaces: Flag.String("workspaces").pipe(
      Flag.withMetavar("pattern"),
      Flag.withDescription(
        `Workspace pattern whose packages rk may change, given once for each (${whenOmitted})`,
      ),
      Flag.atLeast(0),
    ),
    tsCompilerCommand: flag({
      name: "ts-compiler-command",
      metavar: "command",
      description: "TypeScript compiler and its arguments, quoted as one and split on spaces",
    }),
    aiDocs: flag({
      name: "ai-docs",
      metavar: "patterns",
      description:
        'Glob patterns for the folders of AI docs, quoted as one and split on spaces, or "" for none',
    }),
  };
};
