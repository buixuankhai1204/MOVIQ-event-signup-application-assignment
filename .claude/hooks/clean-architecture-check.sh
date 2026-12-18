#!/bin/bash
# PostToolUse hook (Write|Edit). Enforces the layer dependency rule for TypeScript files under
# a src/<layer>/ folder, where layer is one of: domain, usecase, repository, presentation.
#
#   domain       may not import usecase, repository, presentation or a driver (pg, ioredis, express, react)
#   usecase      may not import presentation or a driver
#   repository   may not import usecase or presentation (drivers are allowed here)
#   presentation may not import repository directly (go through a usecase)
#
# Exit 2 blocks further work and feeds the message back to Claude.
set -uo pipefail

INPUT=$(cat)
FILE=$(printf '%s' "$INPUT" | python3 -c "import sys,json; print(json.load(sys.stdin).get('tool_input',{}).get('file_path',''))" 2>/dev/null || echo "")

case "$FILE" in
  *.ts|*.tsx) ;;
  *) exit 0 ;;
esac
[ -f "$FILE" ] || exit 0

LAYER=""
if [[ "$FILE" =~ /src/(domain|usecase|repository|presentation)/ ]]; then
  LAYER="${BASH_REMATCH[1]}"
else
  exit 0
fi

# Import specifiers from import/export-from/require/dynamic import.
IMPORTS=$(grep -oE "(from|require\(|import\()[[:space:]]*['\"][^'\"]+['\"]" "$FILE" \
  | sed -E "s/.*['\"]([^'\"]+)['\"].*/\1/" || true)

VIOLATIONS=""
while IFS= read -r spec; do
  [ -n "$spec" ] || continue
  target=""
  bad=0
  if [[ "$spec" =~ ^(pg|ioredis|redis|express|react|react-dom)(/|$) ]]; then
    target="driver"
  elif [[ "$spec" =~ (^|/)(domain|usecase|repository|presentation)(/|$) ]]; then
    target="${BASH_REMATCH[2]}"
  fi
  [ -n "$target" ] || continue

  case "$LAYER:$target" in
    domain:usecase|domain:repository|domain:presentation|domain:driver) bad=1 ;;
    usecase:presentation|usecase:driver) bad=1 ;;
    repository:usecase|repository:presentation) bad=1 ;;
    presentation:repository) bad=1 ;;
  esac

  if [ "$bad" = 1 ]; then
    VIOLATIONS="${VIOLATIONS}  $LAYER must not import $target: '$spec'\n"
  fi
done <<< "$IMPORTS"

if [ -n "$VIOLATIONS" ]; then
  printf 'Clean architecture violation in %s:\n%b' "$FILE" "$VIOLATIONS" >&2
  echo "Dependencies must point inward: presentation -> usecase -> domain, repository -> domain." >&2
  exit 2
fi
exit 0
