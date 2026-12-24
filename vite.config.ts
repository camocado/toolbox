import { configDefaults, defineConfig } from "vite-plus";
import lint from "./oxlint.config.ts";

export default defineConfig({
  fmt: {
    ignorePatterns: ["**/*.md"],
  },
  lint,
  test: {
    exclude: [
      ...configDefaults.exclude,
      // The Package skills `skills sync` links in: each is tested in its package.
      ".agents/skills/**",
      ".claude/skills/**",
      // Data a test reads, where a fake package may hold tests of its own.
      "**/test/fixtures/**",
    ],
  },
  run: {
    cache: true,
    tasks: {
      // Interactive tasks must not be cached: the task runner captures output
      // instead of attaching a TTY, so prompts print and then exit immediately.
      rk: { command: "rk", cache: false },
      // The built rk in a throwaway Repo, to look at: ai-docs/TESTING.md says when.
      // The build's log goes to stderr, so stdout holds only what the script shows.
      "rk:throwaway": {
        command: "vp run build >&2 && sh packages/repokit/scripts/rk-throwaway.sh",
        cache: false,
      },
      // Vendored skills from camocado/skills, tracked in skills-lock.json.
      // Edit a skill upstream and pull it in: an update overwrites local edits.
      skills: { command: "DISABLE_TELEMETRY=1 skills", cache: false },
    },
  },
});
