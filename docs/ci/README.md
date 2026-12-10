# CI infrastructure audit

## Current delivery policy

- PRs compare their changes with the merge base. On `main`, delivery compares
  against a successfully validated ancestor from this coordinator. If the
  Actions API cannot confirm one, the workflow selects full validation.
  A newer `main` push can cancel an older run without losing its unverified changes.
- The automatic desktop preview still requires Web, native, macOS, and Windows
  validation. Pages uses its own Web and promotional checks. A version tag
  requires the CI Gate, including native validation and all three platform builds.
  Manual Windows checks and packaging do not publish releases.

## Historical baseline

Baseline: `5c31e5c3fac616754785b5c05dc2798266190cbc` (main, 2026-11-29).
The active hybrid-development checkout was not used as the base or modified.

`baseline.json` is frozen **before workflow edits**. It records all six original
workflow definitions (including permissions, secrets expressions, dependencies,
triggers, caches and publication conditions), expanded matrix/step executions,
glob-expanded test files, transitive local test modules, Rust test declarations,
npm entry points and hashes of every test resource. Commands containing inline
assertions and packaged application checks are included, not just test filenames.
`node scripts/ci/inventory.mjs` checks the immutable baseline and rejects changes
to tests, product code, package manifests and CLA. It is audit tooling, not a new
product test suite. npm scripts not invoked by baseline Actions remain available;
they are not silently promoted to new CI requirements.

## Original execution graph

* PR: desktop.windows = Node setup → frontend/MathLive → all Windows Node tests
  → 28 serial browser steps → Rust lib tests → NSIS/portable build → packaged
  WebView2/offline PDF smoke → upload. Manual checks_only omits the Rust/package
  tail; manual release_tag adds the existing signing and publication checks.
* main: Pages deploy in parallel with macos-release. macos-release starts Linux
  web checks, macOS packaging, Windows desktop and all three native geometry
  jobs independently; preview publication needs all four. Linux packaging is
  skipped. Marketing and documentation pushes used the same graph.
* v* tag: Linux web checks + macOS + Windows + Linux packages → formal release.
  Native geometry is **not** a formal-tag prerequisite in the baseline.
* macos-release manual: same package/web graph, without publication unless
  publish_preview=true; then Native replaces Linux and preview publishes.
* native-tex manual/reusable: three OS variants, each serially runs projection
  units, mocked browser modes, frozen TeX/rtex, real engine + Rust, recorded
  pages, desktop WebView, Windows typing modes and optional performance work.
* linux-release manual/reusable: Linux packages and architecture/version checks.
* CLA: trusted pull_request_target/issue_comment workflow, unchanged.

## Findings and policies

Windows Chromium, Linux Chromium, native WKWebView, WebView2 and WebKitGTK are
distinct validation semantics. Native projection units on all three platforms,
real-engine Rust tests, explicit ignored real_native tests, recorded-page browser
editing and both Windows embedded font-cache modes must all remain.

Native browser failures originally used continue-on-error followed by a final
enforcement step. They were ultimately failures, but reported late and allowed
expensive setup to proceed in that same job. Split these into independent strict
jobs. Pages' second deploy step lacked its retry condition and ran after success.

Linux Pages and release web checks share Ubuntu 24.04, Node 22, lockfile, frontend
build, MathLive integration, Chromium and no distinguishing test environment.
Their overlapping units and browser commands may share a successful result only
within the **same run and SHA**. Windows and native variants are retained.

The original migration preserved version/tag validation, deliberate unsigned Windows policy,
ad-hoc macOS signature requirements, checksums, draft-first publishing, CLA or
rulesets. The formal-versus-preview Native gate discrepancy described above was
part of that historical baseline.

## Historical evidence

Raw job/step metadata is in `runs-before/`. Failed runs are not comparable to
successful full runs, and cache warmth cannot be established solely from duration.
PR run 46272658952 succeeded: 11m56s creation-to-completion, 11m48s active Windows
runner. Windows browser work started at 14:25:16Z and ended 14:30:47Z; Rust/package
work only followed it. Pages 46274419443 succeeded in 2m48s (2m41s runner),
including an unnecessary second deploy. Main preview 46273383831 failed in 8m58s;
its pagination and Native failures must remain visible, not be repaired here.

Actual post-refactor measurements and migration/routing verification are recorded
in the final report. No performance improvement is claimed from estimates alone.
