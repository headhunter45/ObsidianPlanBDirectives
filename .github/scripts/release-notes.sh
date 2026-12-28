#!/usr/bin/env bash
# Writes the notes from CHANGELOG.md to $RUNNER_TEMP/release-notes.md. Fails if there are none.
# Used by ci.yml (draft release) and release.yml.
#
# Required env: TAG, VERSION (the tag, without the "v" of older tags), RUNNER_TEMP
set -euo pipefail

: "${TAG:?TAG is required}" "${VERSION:?VERSION is required}" "${RUNNER_TEMP:?RUNNER_TEMP is required}"
SUMMARY="${GITHUB_STEP_SUMMARY:-/dev/null}"

header_version=$(./tools/changelog.sh get-version 2>/dev/null || true)
if [[ "$header_version" != "$VERSION" ]]; then
  echo "::warning title=CHANGELOG.md header says '${header_version:-missing}'::Releasing ${VERSION}, as tagged. Only the notes under the header are used."
fi

if ! ./tools/changelog.sh notes > "$RUNNER_TEMP/release-notes.md" 2> "$RUNNER_TEMP/notes-error.txt"; then
  error=$(cat "$RUNNER_TEMP/notes-error.txt")
  echo "::error title=No release notes for ${TAG}::${error}"
  printf '### Release refused: %s\n\n%s\n' "$TAG" "$error" >> "$SUMMARY"
  exit 1
fi
{ echo "### Release notes for $TAG"; echo; cat "$RUNNER_TEMP/release-notes.md"; } >> "$SUMMARY"
