#!/bin/sh
# Runs the built rk in a new throwaway Repo, and shows its exit code, stdout and stderr apart:
#
#   vpr rk:throwaway [--before <shell>] <arguments for rk>
#
# --before runs in the Repo first, and rk then starts from the folder it leaves the shell in. rk is
# installed in the Repo's node_modules/@camocado/repokit. ai-docs/TESTING.md says when to use this.
set -eu

before=:
if [ "${1-}" = --before ]; then
  before=${2?--before needs a shell command}
  shift 2
fi

repokit=$(cd "$(dirname "$0")/.." && pwd -P)
root=$(cd "$repokit/../.." && pwd -P)
cd "$repokit"
# Vite+'s own node reads the root package.json before it starts Node, so with an unreadable one it
# would fail before rk starts. rk runs on the Node behind it instead.
node=$(node -p process.execPath)

# In this Repo, rk would find its settings file from the throwaway one, and --fix would change it.
temp=$(cd "${TMPDIR:-/tmp}" && pwd -P)
case $temp/ in
  "$root"/*)
    echo "rk wasn't run: the temp folder, $temp, is inside this Repo. Set TMPDIR to one outside it" >&2
    exit 1
    ;;
esac
tmp=$(mktemp -d "$temp/rk-throwaway-XXXXXX")
cleanup() {
  cd /
  # Nothing in a folder made unreadable can be removed until it is readable again.
  chmod -R u+rwX "$tmp" || :
  rm -rf "$tmp"
}
trap cleanup EXIT
# A shell that a signal kills runs no EXIT trap: Ctrl-C, or SIGPIPE once `| head` has read enough.
trap 'exit 1' HUP INT PIPE TERM

repo=$tmp/repo
install=$repo/node_modules/@camocado/repokit
# --before runs in this shell, where setting tmp would change what cleanup deletes.
readonly node tmp install

mkdir -p "$install" "$repo/.rk"
# The bundle holds rk's dependencies, so these alone run as an installed rk does.
cp -R bin dist templates package.json "$install"
"$node" -p '
  const { devEngines } = require(process.argv[1]);
  JSON.stringify({
    name: "throwaway",
    private: true,
    devDependencies: { tsrs: "*" },
    // The pnpm this Repo has installed, so none is looked up online.
    devEngines: { packageManager: { ...devEngines.packageManager, onFail: "ignore" } },
  });
' "$root/package.json" >"$repo/package.json"
cd "$repo"
printf 'packages:\n  - packages/*\n' >pnpm-workspace.yaml
printf 'node_modules/\n' >.gitignore
cat >.rk/settings.json <<'JSON'
{ "privateScope": "@acme", "publicScope": "@acme-public", "tsCompiler": "tsrs", "effectTsGo": false }
JSON
# Several commands ask git which files the Repo has.
git init --quiet

not_run() {
  cleanup
  echo "rk wasn't run: --before failed or ended early" >&2
  exit 1
}
# An exit or a syntax error in --before ends this shell, whatever follows the eval.
trap not_run EXIT
eval "$before" >&2 || exit 1
trap cleanup EXIT

code=0
# With its temp folder in here, what rk leaves there goes too, such as Node's compile cache.
TMPDIR=$tmp "$node" "$install/bin/bin.mjs" "$@" \
  </dev/null >"$tmp/stdout" 2>"$tmp/stderr" || code=$?

echo "exit code: $code"
for stream in stdout stderr; do
  if [ -s "$tmp/$stream" ]; then
    printf '\n--- %s\n' "$stream"
    cat "$tmp/$stream"
  else
    printf '\n--- %s (empty)\n' "$stream"
  fi
done
