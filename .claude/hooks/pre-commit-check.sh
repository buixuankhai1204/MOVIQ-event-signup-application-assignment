#!/bin/bash
# PreToolUse hook (Bash). Acts only on `git commit`; every other Bash call passes through.
# For each Node/TypeScript package that owns a staged file, runs its `typecheck`, `lint` and
# `test` npm scripts when they exist. Packages without node_modules or scripts are skipped.
# Exit 2 blocks the commit and feeds the failures back to Claude.
set -uo pipefail

INPUT=$(cat)
TOOL_NAME=$(printf '%s' "$INPUT" | python3 -c "import sys,json; print(json.load(sys.stdin).get('tool_name',''))" 2>/dev/null || echo "")
[ "$TOOL_NAME" = "Bash" ] || exit 0

COMMAND=$(printf '%s' "$INPUT" | python3 -c "import sys,json; print(json.load(sys.stdin).get('tool_input',{}).get('command',''))" 2>/dev/null || echo "")
echo "$COMMAND" | grep -qE '(^|&&|;|\|)\s*git\s+commit\b' || exit 0

REPO_ROOT=$(git rev-parse --show-toplevel)
cd "$REPO_ROOT" || exit 0

STAGED=$(git diff --cached --name-only --diff-filter=ACM || true)
[ -n "$STAGED" ] || exit 0

# Nearest directory with a package.json for each staged JS/TS file.
PKG_DIRS=$(echo "$STAGED" | grep -E '\.(ts|tsx|js|jsx)$' | while read -r f; do
  dir=$(dirname "$f")
  while [ "$dir" != "." ] && [ ! -f "$dir/package.json" ]; do dir=$(dirname "$dir"); done
  [ -f "$dir/package.json" ] && echo "$dir"
done | sort -u)

[ -n "$PKG_DIRS" ] || exit 0

FAILED=0
FAIL_MSG=""

for pkg in $PKG_DIRS; do
  if [ ! -d "$pkg/node_modules" ]; then
    echo "skip $pkg: node_modules missing (run npm install in $pkg)" >&2
    continue
  fi
  for script in typecheck lint test; do
    HAS_SCRIPT=$(node -e "const p=require('./$pkg/package.json'); process.stdout.write(p.scripts && p.scripts['$script'] ? 'yes' : 'no')" 2>/dev/null || echo "no")
    [ "$HAS_SCRIPT" = "yes" ] || continue
    if ! OUT=$(cd "$pkg" && npm run -s "$script" 2>&1); then
      FAILED=1
      FAIL_MSG="${FAIL_MSG}$pkg: npm run $script failed\n${OUT}\n\n"
    fi
  done
done

if [ "$FAILED" -ne 0 ]; then
  printf '%b' "$FAIL_MSG" >&2
  echo "Commit blocked: fix the failures above, then commit again." >&2
  exit 2
fi
exit 0
