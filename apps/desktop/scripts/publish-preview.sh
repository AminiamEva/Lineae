#!/usr/bin/env bash
set -euo pipefail

# Main pushes publish automatically; other branches need an explicit manual
# request. Never replace a stable release.
if [[ "$GITHUB_EVENT_NAME" == workflow_dispatch ]]; then
  [[ "$PUBLISH_PREVIEW" == true ]]
else
  [[ "$GITHUB_EVENT_NAME" == push && "$GITHUB_REF" == refs/heads/main ]]
fi
[[ "$GITHUB_SHA" =~ ^[0-9a-f]{40}$ && "$GITHUB_RUN_ID" =~ ^[0-9]+$ ]]
test "$(git rev-parse HEAD)" = "$GITHUB_SHA"
tag="desktop-preview-$GITHUB_RUN_ID"
short=${GITHUB_SHA:0:8}
out=artifacts/preview

(cd artifacts/windows && sha256sum -c SHA256SUMS.txt)
(cd artifacts/macos && sha256sum -c SHA256SUMS)
installers=(artifacts/windows/*-setup.exe)
test "${#installers[@]}" = 1 && test -s "${installers[0]}"
mkdir -p "$out"
cp "${installers[0]}" "$out/Lineae-preview-$short-windows-x64-setup.exe"
cp artifacts/windows/Lineae-portable.zip "$out/Lineae-preview-$short-windows-x64-portable.zip"
cp "artifacts/macos/Lineae-$VERSION-aarch64.dmg" "$out/Lineae-preview-$short-macos-arm64.dmg"
cp "artifacts/macos/Lineae-$VERSION-aarch64.app.zip" "$out/Lineae-preview-$short-macos-arm64.app.zip"
git archive --format=tar.gz --prefix="Lineae-$short/" --output="$out/Lineae-$short-source.tar.gz" HEAD
cp tests/native-math/fixtures/empty-denominator.tex "$out/empty-denominator.tex"
cp tests/native-math/fixtures/filled-denominator.tex "$out/filled-denominator.tex"
cp docs/native-tex/baseline.json "$out/engine-baseline.json"
cp docs/native-tex/resources.json "$out/native-resource-notices.json"
git archive --format=zip --output="$out/Lineae-native-project-fixture.zip" HEAD:tests/native-math/fixtures/lua-project
cat > "$out/BUILD.txt" <<EOF
Channel: desktop preview (not a stable release)
Application manifest version: $VERSION
Commit: $GITHUB_SHA
Workflow: $GITHUB_SERVER_URL/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID
Windows: x64, unsigned
macOS: Apple Silicon only, ad-hoc signed, not notarized
Desktop document default: LuaLaTeX on first launch; the status bar remembers the selected engine.
Native pages use rtex output. The focused block uses ProseMirror and MathLive for editing.
The XeLaTeX-aligned editor is available from the same engine switch.
The preview includes rtex. LuaLaTeX and its TeX packages come from the user's TeX distribution.
PDF.js includes its licensed unmodified standard-font and Adobe CMap resources.
The application identifier and preference storage are shared with stable Lineae.
Back up documents and exported preferences before testing.
EOF
cat > "$out/RELEASE-NOTES.md" <<EOF
## Two-device desktop preview

Commit: \`$GITHUB_SHA\`; application manifest version: \`$VERSION\`.
This is a separate **prerelease**, not an update to the stable release.

- **Windows x64:** offline installer or portable ZIP. Unsigned; no trusted publisher identity.
- **macOS Apple Silicon:** DMG or app ZIP. Ad-hoc signed, not notarized; macOS may block first launch.
- Both packages, checksums, exact tracked source, denominator samples and an authored LuaLaTeX project fixture are included.
- No Intel Mac or Linux package is part of this preview.
- Packages retain the stable application's identifier and preference storage; back up documents and exported preferences.
- LuaLaTeX opens in Document mode by default. Both downloads include rtex 0.0.8 and its support files. A local LuaLaTeX installation and explicit document trust are required.
- Use the engine button in the bottom-right status bar to switch between the native LuaLaTeX document and the existing XeLaTeX-aligned editor.
- Native editing coverage and remaining gaps are recorded in the compatibility inventory.

### Known issues in the PR #81 preview

- **BUG-105 (open, P0, deferred).** After another window saves the same file, an older window can still show a stale Saved status.
- **HYBRID-AUDIT-03 (open).** Pressing Shift+Enter at the start of a paragraph can insert a standalone line break and cause LuaLaTeX to report “There's no line here to end”.

Check \`BUILD.txt\` and \`SHA256SUMS\`, then follow
[the two-device checklist]($GITHUB_SERVER_URL/$GITHUB_REPOSITORY/blob/$GITHUB_SHA/docs/native-tex/README.md).
Record outcomes against this commit, not just the manifest version.

[Remote build and test results]($GITHUB_SERVER_URL/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID).
EOF
(
  cd "$out"
  sha256sum ./* > SHA256SUMS
  sha256sum -c SHA256SUMS
)
assets=("$out"/*)
# Draft until every asset has uploaded. Refuse to overwrite an existing preview.
ref=$(git ls-remote origin "refs/tags/$tag" "refs/tags/$tag^{}")
if [[ -n "$ref" ]]; then
  target=$(awk '/\^\{\}$/ { peeled=$1 } NR==1 { direct=$1 } END {print peeled ? peeled : direct}' <<<"$ref")
  [[ "$target" == "$GITHUB_SHA" ]] || { echo 'Preview tag points to a different commit' >&2; exit 1; }
  tag_flags=(--verify-tag)
else
  tag_flags=(--target "$GITHUB_SHA")
fi
if ! gh release create "$tag" "${assets[@]}" "${tag_flags[@]}" --draft \
  --prerelease --latest=false --title "Lineae desktop preview $short" \
  --notes-file "$out/RELEASE-NOTES.md"; then
  echo "If GitHub denied automatic tag creation, verify this run's successful prerequisites, create $tag at $GITHUB_SHA, and rerun only the failed publish job." >&2
  exit 1
fi
gh release edit "$tag" --draft=false
