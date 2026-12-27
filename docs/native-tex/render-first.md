# LuaLaTeX render-first surface

This experiment is opt-in. Run the normal desktop staging and build steps
after changes to `apps/desktop/scripts/rtex-core.patch`. Launch
`lineae.exe --lua-surface=render-first` and select Lua if needed. This
passes `?native-workspace=1&lua-surface=render-first` to the editor. Verify the preview has
`data-lua-surface="render-first"`. Remove the parameter and reload to return
to the standard surface.

## What determines the visible sheet

The desktop session requests a page PDF at open. Its rtex child registers
the PDF of a completed layout even when all display lists are exact.
The web client requests bytes by session, revision and layout version.
PDF.js paints the entire sheet. A file path never serves as an editing
capability. Source spans and display-list geometry determine which
operations are available on that sheet. Missing mappings alone do not
require a second compile or a source placeholder.

Prose and table interactions use the existing paragraph overlay. The
context menu receives the resolved rich selection. A mixed paragraph can
expose verified literal edges while leaving generated glyphs untouched.
An unambiguous axis-aligned raster can use the existing image NodeView's
resize transaction. Right-clicking that graphic opens the image menu.
For an uncropped PNG in a document with adjustbox available, try cropping
with the east handle, applying the crop and opening it again. The overlay
shows the uncut image and restores the previous handle position. Apply a
second crop and undo twice. The trim belongs to one adjustbox wrapper.
Reopening requires a loaded original with matching aspect ratio and
supported trim lengths (cm, mm, pt or in). Escape cancels the preview.
A new revision or zoom invalidates old controls.

For a current PDF with an empty paragraph, only the existing insertion
point is available without a glyph hit. Nearby blank paper must not
place a new text selection. The full browser scenario tests this path,
IME, display equations, fractions, command boundaries and nested lists.

## Verification

From the repository root run `npm run build` and stage the patched rtex
with `node apps/desktop/scripts/stage-rtex.mjs`. Set `RTEX_EXECUTABLE` to
the absolute path of the staged binary and `RTEX_TEXLIVE_BIN` to the
TeX Live binary directory. Use these commands in PowerShell.

~~~powershell
node --test tests/native-render-first.test.mjs
node tests/native-hybrid-baseline-browser.cjs --app --render-first
foreach ($case in '--without-bindings','--mixed','--menu','--image','--lines-and-cells','--hidpi') {
  node tests/native-hybrid-baseline-browser.cjs --app --render-first $case
  if ($LASTEXITCODE) { throw $case }
}
$env:LINEAE_RTEX_PATH=$env:RTEX_EXECUTABLE
cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml --lib real_render_first_page_pdf -- --ignored --nocapture
~~~

On Windows, run the existing desktop typing fixture against the actual
WebView2 engine with a fresh profile from the repository root.

~~~powershell
node apps/desktop/scripts/stage.mjs
cargo build --locked --manifest-path apps/desktop/src-tauri/Cargo.toml
$env:WEBVIEW2_USER_DATA_FOLDER=Join-Path $env:TEMP ([guid]::NewGuid().ToString('N'))
& apps/desktop/src-tauri/target/debug/lineae.exe --lineae-hybrid-typing-check --lua-surface=render-first
~~~

The browser harness captures a real rtex layout and replays desktop IPC.
The Rust test exercises the host separately. The pixel comparison uses an
independent LuaLaTeX compile, the same PDF.js version and scale, and
nonprinting marks turned off. It compares both canvas data and Chromium
screenshots. It does not establish identity during an active rich edit,
at arbitrary device scales or on the packaged WebView.

## Limits

Package availability follows the installed TeX distribution, staged project
assets and compiler restrictions. A failed compile cannot supply a new
correct page. Generated text, ambiguous occurrences, rotated images,
complex figure options, math and other specialized editing targets need
their own interaction tests before claiming parity. Keep the default
surface available until the editing contract and latency checks pass.
