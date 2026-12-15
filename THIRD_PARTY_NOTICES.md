# Third-party notices

Lineae incorporates or uses the following upstream components. Their respective copyright notices and licence terms apply.

| Component | Use in Lineae | Source / notices |
| --- | --- | --- |
| Shiki 4.6.1 / VS Code TextMate / Oniguruma | Offline code-block syntax highlighting with Light+ and Dark+ | [Shiki](https://github.com/shikijs/shiki/tree/v4.6.1); [bundled MIT and BSD notices](apps/web/assets/licenses/code-highlighting.txt); exact dependencies in `package-lock.json` |
| CircuiTikZ-Designer | Adapted circuit editor | [Upstream repository](https://github.com/Circuit2TikZ/CircuiTikZ-Designer); attribution in `apps/web/src/tikz/` |
| mp-tikz-wasm | Browser TikZ runtime | [Upstream repository](https://github.com/jmckalex/mp-tikz-wasm); the [installer](scripts/install-mp-tikz-wasm.mjs) preserves upstream licence files and notices |
| realtime-tex | Native TeX layout backend | [Upstream repository](https://github.com/HenryXiaoYang/realtime-tex); pinned and patched by [stage-rtex.mjs](apps/desktop/scripts/stage-rtex.mjs) |
| realtime-tex-vsc-plugin | Vendored display-list renderer | [Source, revision and modifications](apps/web/src/typesetting/rtex/upstream/SOURCES.md) |
| MathLive | Mathematical input | [Upstream repository](https://github.com/arnog/mathlive); [installation and local patches](scripts/install-mathlive.mjs) |

Other dependencies, including Tiptap, ProseMirror, CodeMirror, esbuild, opentype.js and Tauri, are recorded in the applicable package manifests and lockfiles. This overview supplements, rather than replaces, the notices and licence texts supplied with individual components.
