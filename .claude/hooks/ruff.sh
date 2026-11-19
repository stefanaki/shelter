#!/bin/sh
# PostToolUse on Edit|Write: format and lint the edited Python file. Remaining lint errors go
# back to Claude (exit 2) so they are fixed while the file is still in focus.
cd "${CLAUDE_PROJECT_DIR:-.}" || exit 0
[ -f pyproject.toml ] || exit 0  # before slice 0 there is no workspace yet

file=$(jq -r '.tool_input.file_path // .tool_response.filePath // empty')
case "$file" in
  *.py) ;;
  *) exit 0 ;;
esac
[ -f "$file" ] || exit 0

out=$(uv run --quiet ruff check --fix --quiet "$file" 2>&1)
lint=$?
uv run --quiet ruff format --quiet "$file"  # after the fixes, which can leave blank lines
if [ "$lint" -ne 0 ]; then
  printf '%s\n' "$out" >&2
  exit 2
fi
