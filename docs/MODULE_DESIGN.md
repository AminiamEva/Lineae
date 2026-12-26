# Designing a Lineae module

A module edits a document concept. Choose the shortest path from the user's current selection to a valid change. A package name alone rarely warrants a new window.

## Choose the editing surface

| Task | Surface | Example |
| --- | --- | --- |
| Change text, a formula, a cell, a list item or a container body | Existing in-place editor and its selection | Keep the cursor in the edited cell. |
| Change a literal macro call | Argument editor on the call or Objects → Arguments inside a formula | Edit the argument of `\norm{x+y}` and preserve the macro. |
| Change loading, options, or global defaults | Modules → Packages | Keep `\usepackage{enumitem}` separate from `\setlist[enumerate,2]{…}`. |
| Change metadata, fonts, layout, headings or page furniture | Document Setup | Keep units attached to values and show scope. |
| Define commands, environments, counters, colors or terms | Definitions | Edit a new term directly in its list. Show the short and long forms for an acronym. |
| Change a citation record, reference target or linked path | Bibliography, Cross-references or Resource Links | Preserve the owning file. Show the affected uses before a bulk replacement. |
| Edit a diagram, plot, algorithm, box, caption or quantity | Objects | Edit points as coordinates and arrows by endpoints. Keep unknown paths intact. |
| Edit a code listing | Objects → Code | Keep the language and options outside the code buffer. Treat its contents as literal text. |
| Interpret a dynamic definition or unsupported grammar | Local source editor or jump to the exact source | Keep the original source and the last valid rendering. |

Add a tab to the relevant window when the working set is shared. A separate window needs a distinct task, state and validation model. Use a borderless icon and localized label on the Modules ribbon. Keep startup navigation out of document tools.

## Design the interaction before the fields

1. Start from the current object when it can be identified. For a collection, show the identifying value and a useful second value. Filter on both. Keep source order where precedence matters.
2. In an empty collection, expose a usable first row. Open a draft at the add control, focus the first editable field, and return focus to the saved row or the cancelled trigger. Keep the window anchored when a row expands. A new row remains a draft until submission.
3. Keep declaration and invocation ranges in their owning files. Resolve project package signatures against the current project, skip ambiguous providers and edit only the chosen call. Choose controls that express constraints. For a theorem, offer independent, shared, parent-scoped and unnumbered modes. Show a counter field only when needed. For a glossary, distinguish a fixed key from editable spelling and description. Put uncommon literal options behind a disclosure or a source action.
4. Keep short labels beside their controls, aligned across rows. Reserve stacked fields for multiline material. Let the content scroll inside a bounded window. Keep actions reachable at narrow widths, long translations and high zoom. Avoid a blank second pane with a duplicate action.
5. Reuse `src/ui/module-window.mjs`, `module-controls.mjs`, `module-option-editor.mjs` and the shared UI tokens under `apps/web`. Keep surfaces neutral. Reserve logo green for emphasis, selection and the primary action. Preserve existing toolbar animation.
6. Design English first and supply Chinese labels in the project's `[zh, en]` order. Use actual labels and localized accessible names for icon actions. Keep keyboard focus visible. Follow the shared platform close control, red at the upper left on macOS and an X at the upper right on Windows and Linux.
7. Enter submits a single-line form. Respect multiline input and IME composition. Escape cancels the active draft before closing the window. Show actionable errors alongside the offending controls and keep the draft available.

## Source and history

- Put mutually exclusive package load flags in `packageSwitches`. Retain unknown options in their original order. Keep contradictory flags as separate rows so the author decides which one to remove. Test form → TeX → form before applying and undoing the change.
- Define argument shapes in `apps/web/latex/document-modules.mjs`. For inline calls use `package-commands.mjs` and the existing signature reader. For package defaults register the setup command, target grammar and concrete options in `package-settings.mjs`. Check each spelling against its owning package.
- Read through `documentModule(bridge, dialog)`. Use the actual file, preamble or body scope. Require an unambiguous provider for semantic edits. Exclude comments, literal code, inactive branches and ambiguous expansions. When uncertain, offer source access.
- Derive controls from records. Preserve optional absence versus an explicit empty group, whitespace, stars, comments, grouped declarations, repeated keys, nested delimiters and line endings. Never expand user commands to save an edit. Keep unknown fields verbatim.
- Validate before mutation. Use `session.change` for each range and one `session.apply` for the action. Reject stale snapshots and overlapping ranges. Refresh records after a successful commit. Use the editor's selection and history. Cancelling makes no document change.
- Keep editing shared between XeLaTeX and LuaLaTeX. Preserve engine-specific layout and dependency checks. A preview is derived state. Reject obsolete revisions and keep input responsive. Never enable external commands automatically.

## Acceptance

Exercise create, reopen, edit, cancel, search, source jump, invalid input, stale input, undo, redo and save where applicable. Compare exact LF and CRLF source with untouched neighbors. Exercise both languages, a narrow window, keyboard-only operation and both editor profiles. Check focus, scroll, clipping and icon alignment. Inspect the compiled output for layout-sensitive features.

Run the relevant checks from the repository root.

```sh
node --test tests/document-modules.test.mjs tests/package-support.test.mjs tests/supported-commands.test.mjs
npm run build
node tests/workspace-navigation-browser.cjs
node tests/package-support-browser.cjs
```

For a catalogue-wide import check, run `node tests/package-support-browser.cjs --all-packages`. This opens each applicable specimen on both engine profiles and exercises typing, undo and redo in the next paragraph. It checks the exact source after each edit. It does not establish visual fidelity or the editability of every feature inside a specimen.

Update [the editing contract](EDITING_FEATURE_CONTRACT.md) and [the supported command list](supported-commands.md). Record the exact command form, editor surface, engine, dependencies and limits. Keep insertion, source preservation, parameter editing, rendering and native compilation as separate evidence. A whole-package claim requires an inventory of the target version's public commands, environments, options and interactions, with passing checks for the applicable editing and typesetting paths. One missing or unverified feature keeps the package incomplete.
