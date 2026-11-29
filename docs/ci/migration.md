# Test execution migration

Baseline: `5c31e5c3fac616754785b5c05dc2798266190cbc`. Commands, expanded files, environment, original triggers, prerequisites and matrix values are in [migration.json](migration.json); that file contains the complete records, including inline assertions and transitive test modules.

| Original workflow / job / step / platform | Destination | Equivalence |
|---|---|---|
| cla.yml:check:single:1 — Verify CLA using trusted repository data | cla.yml / check / Verify CLA using trusted repository data | exact command and platform |
| desktop.yml:windows:single:3 — Validate application version and release request | desktop-ci.yml / windows / Validate application version and release request | exact command and platform |
| desktop.yml:windows:single:7 — Data tests | web-ci.yml / project / Data tests | exact command and platform |
| desktop.yml:windows:single:8 — UI tests | web-ci.yml / project / UI tests | exact command and platform |
| desktop.yml:windows:single:9 — Bib backend tests | web-ci.yml / project / Bib backend tests | exact command and platform |
| desktop.yml:windows:single:11 — Requested document regressions | web-ci.yml / layout / Requested document regressions | exact command and platform |
| desktop.yml:windows:single:12 — Appendix numbering and source editing | web-ci.yml / layout / Appendix numbering and source editing | exact command and platform |
| desktop.yml:windows:single:13 — Book style gallery integration | web-ci.yml / layout / Book style gallery integration | exact command and platform |
| desktop.yml:windows:single:14 — XeLaTeX paragraph reference | web-ci.yml / layout / XeLaTeX paragraph reference | exact command and platform |
| desktop.yml:windows:single:15 — Wrapfigure alignment | web-ci.yml / layout / Wrapfigure alignment | exact command and platform |
| desktop.yml:windows:single:16 — Table row/column insert keeps scroll | web-ci.yml / layout / Table row/column insert keeps scroll | exact command and platform |
| desktop.yml:windows:single:17 — Table toolbar actions keep scroll | web-ci.yml / layout / Table toolbar actions keep scroll | exact command and platform |
| desktop.yml:windows:single:18 — Table row insert leaves earlier pages intact | web-ci.yml / layout / Table row insert leaves earlier pages intact | exact command and platform |
| desktop.yml:windows:single:19 — Table pagination stays stable across selection | web-ci.yml / layout / Table pagination stays stable across selection | exact command and platform |
| desktop.yml:windows:single:20 — Image crop, sizing and wrap centering | web-ci.yml / layout / Image crop, sizing and wrap centering | exact command and platform |
| desktop.yml:windows:single:21 — Image grouping and subfigure tabs | web-ci.yml / layout / Image grouping and subfigure tabs | exact command and platform |
| desktop.yml:windows:single:22 — Title date metadata | web-ci.yml / layout / Title date metadata | exact command and platform |
| desktop.yml:windows:single:23 — xeCJK paragraph reference | web-ci.yml / layout / xeCJK paragraph reference | exact command and platform |
| desktop.yml:windows:single:24 — Project separators and shared paper | web-ci.yml / project / Project separators and shared paper | exact command and platform |
| desktop.yml:windows:single:25 — Project source boundaries and marker layout | web-ci.yml / project / Project source boundaries and marker layout | exact command and platform |
| desktop.yml:windows:single:26 — Project reopen editing and source selection | web-ci.yml / project / Project reopen editing and source selection | exact command and platform |
| desktop.yml:windows:single:27 — Project usability and folded includes | web-ci.yml / project / Project usability and folded includes | exact command and platform |
| desktop.yml:windows:single:29 — Project rendering parity | web-ci.yml / project / Project rendering parity | exact command and platform |
| desktop.yml:windows:single:30 — Project editing boundary regressions | web-ci.yml / project / Project editing boundary regressions | exact command and platform |
| desktop.yml:windows:single:31 — Pagination idempotency across modes | web-ci.yml / layout / Pagination idempotency across modes | exact command and platform |
| desktop.yml:windows:single:32 — Workspace navigation regressions | web-ci.yml / project / Workspace navigation regressions | exact command and platform |
| desktop.yml:windows:single:33 — Continuous project Document regressions | web-ci.yml / project / Continuous project Document regressions | exact command and platform |
| desktop.yml:windows:single:34 — File tree interaction regressions | web-ci.yml / project / File tree interaction regressions | exact command and platform |
| desktop.yml:windows:single:35 — Project workspace regressions | web-ci.yml / project / Project workspace regressions | exact command and platform |
| desktop.yml:windows:single:36 — Browser regressions | web-ci.yml / editing / Browser regressions<br>web-ci.yml / linux / Web and release-policy regressions | exact command and platform |
| desktop.yml:windows:single:37 — Math editing browser regressions | web-ci.yml / editing / Math editing browser regressions<br>web-ci.yml / linux / Web and release-policy regressions | exact command and platform |
| desktop.yml:windows:single:38 — Platform shortcuts and YAML native bindings | web-ci.yml / editing / Platform shortcuts and YAML native bindings<br>web-ci.yml / linux / Web and release-policy regressions | exact command and platform |
| desktop.yml:windows:single:39 — Fullscreen shortcut priority regressions | web-ci.yml / editing / Fullscreen shortcut priority regressions<br>web-ci.yml / linux / Web and release-policy regressions | exact command and platform |
| desktop.yml:windows:single:40 — Project session regressions | web-ci.yml / project / Project session regressions | exact command and platform |
| desktop.yml:windows:single:45 — Native project integrity tests | desktop-ci.yml / windows / Native project integrity tests | exact command and platform |
| desktop.yml:windows:single:48 — Packaged WebView2 and offline PDF smoke test | desktop-ci.yml / windows / Packaged WebView2 and offline PDF smoke test | exact command and platform |
| desktop.yml:windows:single:49 — Verify Windows signatures | desktop-ci.yml / windows / Verify Windows signatures | exact command and platform |
| linux-release.yml:build:single:3 — Validate desktop versions | linux-release.yml / build / Validate desktop versions | exact command and platform |
| linux-release.yml:build:single:11 — Verify packages and checksum | linux-release.yml / build / Verify packages and checksum | exact command and platform |
| macos-release.yml:web:single:6 — Web and release-policy regressions | web-ci.yml / linux / Web and release-policy regressions | exact command and platform |
| macos-release.yml:build:single:3 — Validate application version | macos-build.yml / build / Validate application version | exact command and platform |
| macos-release.yml:build:single:6 — Check runner and install dependencies | macos-build.yml / build / Check runner and install dependencies | exact command and platform |
| macos-release.yml:build:single:9 — Verify and package release assets | macos-build.yml / build / Verify and package release assets | exact command and platform |
| native-tex.yml:geometry:macos-15:7 — Probe harness and projection unit tests | native-ci.yml / browser / Probe harness and projection unit tests | exact command and platform |
| native-tex.yml:geometry:macos-15:10 — Verify browser editing with and without the legacy engine | native-ci.yml / browser / Native preview with legacy engine<br>native-ci.yml / browser / Native-only preview<br>native-ci.yml / browser / Math editing with native mock | three strict independent steps; exact mode-prefixed commands |
| native-tex.yml:geometry:macos-15:14 — Download and verify the pinned rtex release | native-ci.yml / geometry / Download and verify the pinned rtex release | same pinned archive/hash assertion; verified archive cache and staging reuse |
| native-tex.yml:geometry:macos-15:15 — Observe real geometry and a revision-matched warm edit | native-ci.yml / geometry / Prepare production geometry projections<br>native-ci.yml / geometry / Replay real hybrid editing<br>native-ci.yml / geometry / Probe real rtex geometry and warm edits<br>native-ci.yml / geometry / Stage verified native assets<br>native-ci.yml / geometry / Native Rust unit and integration tests<br>native-ci.yml / geometry / Explicit real-native Rust acceptance<br>native-ci.yml / geometry / Verify repeated raster geometry | exact original shell segments, environment and test arguments split into strict dependent phases |
| native-tex.yml:geometry:macos-15:16 — Verify edits against recorded LuaLaTeX pages | native-ci.yml / geometry / Verify edits against recorded LuaLaTeX pages | exact command and platform |
| native-tex.yml:geometry:macos-15:17 — Check the engine-off workspace in the desktop WebView | native-ci.yml / geometry / Check the engine-off workspace in the desktop WebView | exact command and platform |
| native-tex.yml:geometry:macos-15:18 — Type continuously in the Windows desktop Lua document | native-ci.yml / geometry / Type continuously in the Windows desktop Lua document | exact command and platform |
| native-tex.yml:geometry:macos-15:19 — Measure line stability during real WebView composition and native repaint | native-ci.yml / geometry / Measure line stability during real WebView composition and native repaint | exact command and platform |
| native-tex.yml:geometry:macos-15:20 — Measure the legacy browser on the same source and edits | native-ci.yml / geometry / Measure the legacy browser on the same source and edits | exact command and platform |
| native-tex.yml:geometry:windows-latest:7 — Probe harness and projection unit tests | native-ci.yml / browser / Probe harness and projection unit tests | exact command and platform |
| native-tex.yml:geometry:windows-latest:10 — Verify browser editing with and without the legacy engine | native-ci.yml / browser / Native preview with legacy engine<br>native-ci.yml / browser / Native-only preview<br>native-ci.yml / browser / Math editing with native mock | three strict independent steps; exact mode-prefixed commands |
| native-tex.yml:geometry:windows-latest:14 — Download and verify the pinned rtex release | native-ci.yml / geometry / Download and verify the pinned rtex release | same pinned archive/hash assertion; verified archive cache and staging reuse |
| native-tex.yml:geometry:windows-latest:15 — Observe real geometry and a revision-matched warm edit | native-ci.yml / geometry / Prepare production geometry projections<br>native-ci.yml / geometry / Replay real hybrid editing<br>native-ci.yml / geometry / Probe real rtex geometry and warm edits<br>native-ci.yml / geometry / Stage verified native assets<br>native-ci.yml / geometry / Native Rust unit and integration tests<br>native-ci.yml / geometry / Explicit real-native Rust acceptance<br>native-ci.yml / geometry / Verify repeated raster geometry | exact original shell segments, environment and test arguments split into strict dependent phases |
| native-tex.yml:geometry:windows-latest:16 — Verify edits against recorded LuaLaTeX pages | native-ci.yml / geometry / Verify edits against recorded LuaLaTeX pages | exact command and platform |
| native-tex.yml:geometry:windows-latest:17 — Check the engine-off workspace in the desktop WebView | native-ci.yml / geometry / Check the engine-off workspace in the desktop WebView | exact command and platform |
| native-tex.yml:geometry:windows-latest:18 — Type continuously in the Windows desktop Lua document | native-ci.yml / geometry / Type continuously in the Windows desktop Lua document | exact command and platform |
| native-tex.yml:geometry:windows-latest:19 — Measure line stability during real WebView composition and native repaint | native-ci.yml / geometry / Measure line stability during real WebView composition and native repaint | exact command and platform |
| native-tex.yml:geometry:windows-latest:20 — Measure the legacy browser on the same source and edits | native-ci.yml / geometry / Measure the legacy browser on the same source and edits | exact command and platform |
| native-tex.yml:geometry:ubuntu-24.04:7 — Probe harness and projection unit tests | native-ci.yml / browser / Probe harness and projection unit tests | exact command and platform |
| native-tex.yml:geometry:ubuntu-24.04:10 — Verify browser editing with and without the legacy engine | native-ci.yml / browser / Native preview with legacy engine<br>native-ci.yml / browser / Native-only preview<br>native-ci.yml / browser / Math editing with native mock | three strict independent steps; exact mode-prefixed commands |
| native-tex.yml:geometry:ubuntu-24.04:14 — Download and verify the pinned rtex release | native-ci.yml / geometry / Download and verify the pinned rtex release | same pinned archive/hash assertion; verified archive cache and staging reuse |
| native-tex.yml:geometry:ubuntu-24.04:15 — Observe real geometry and a revision-matched warm edit | native-ci.yml / geometry / Prepare production geometry projections<br>native-ci.yml / geometry / Replay real hybrid editing<br>native-ci.yml / geometry / Probe real rtex geometry and warm edits<br>native-ci.yml / geometry / Stage verified native assets<br>native-ci.yml / geometry / Native Rust unit and integration tests<br>native-ci.yml / geometry / Explicit real-native Rust acceptance<br>native-ci.yml / geometry / Verify repeated raster geometry | exact original shell segments, environment and test arguments split into strict dependent phases |
| native-tex.yml:geometry:ubuntu-24.04:16 — Verify edits against recorded LuaLaTeX pages | native-ci.yml / geometry / Verify edits against recorded LuaLaTeX pages | exact command and platform |
| native-tex.yml:geometry:ubuntu-24.04:17 — Check the engine-off workspace in the desktop WebView | native-ci.yml / geometry / Check the engine-off workspace in the desktop WebView | exact command and platform |
| native-tex.yml:geometry:ubuntu-24.04:18 — Type continuously in the Windows desktop Lua document | native-ci.yml / geometry / Type continuously in the Windows desktop Lua document | exact command and platform |
| native-tex.yml:geometry:ubuntu-24.04:19 — Measure line stability during real WebView composition and native repaint | native-ci.yml / geometry / Measure line stability during real WebView composition and native repaint | exact command and platform |
| native-tex.yml:geometry:ubuntu-24.04:20 — Measure the legacy browser on the same source and edits | native-ci.yml / geometry / Measure the legacy browser on the same source and edits | exact command and platform |
| pages.yml:deploy:single:5 — step 5 | web-ci.yml / linux / Web and release-policy regressions | exact command and platform |
| pages.yml:deploy:single:6 — step 6 | web-ci.yml / linux / Web and release-policy regressions | exact command and platform |
| pages.yml:deploy:single:9 — step 9 | web-ci.yml / linux / Web and release-policy regressions | exact command and platform |
| pages.yml:deploy:single:10 — step 10 | web-ci.yml / linux / Web and release-policy regressions | exact command and platform |
| pages.yml:deploy:single:11 — step 11 | web-ci.yml / linux / Web and release-policy regressions | exact command and platform |
| pages.yml:deploy:single:12 — step 12 | web-ci.yml / linux / Web and release-policy regressions | exact command and platform |
| pages.yml:deploy:single:13 — Version browser assets | pages.yml / deploy / Version browser assets | exact command and platform |
