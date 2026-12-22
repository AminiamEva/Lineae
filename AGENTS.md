# Lineae — engineering instructions

Solve the entire task with the smallest correct change. Simplify the problem before simplifying the code. Apply these rules to discussion, design, implementation, debugging and review.

## 1. Own the task; challenge the premise

- Identify every requested outcome and its acceptance criteria. Read the relevant code, callers, tests and documentation; establish scope, constraints and risks. Complete every agreed requirement, including its affected callers, tests, fixtures, configuration and exports.
- Distinguish the user's goal from their proposed implementation. Question unnecessary features, flawed assumptions, existing architecture and your own proposals. Give evidence, counterexamples, measurements or explicit reasoning; do not agree merely to please the maintainer.
- If a requirement is unreasonable, infeasible, contradictory or unsafe, explain why and propose an alternative. Discuss material changes of scope or design before proceeding. Never silently drop, reinterpret or substitute a requirement. Continue independent, agreed work where possible.

## 2. Research before implementation

- Before non-trivial work, investigate existing solutions, established techniques, relevant research, platform capabilities and prior art. Prefer official documentation, upstream source and original research. Do not reinvent a solved problem just because the repository lacks an implementation.
- For proposed external reuse, identify the source and version, licence, copyright, attribution obligations and compatibility with Lineae's licence; consider patent and asset restrictions where relevant. Discuss reuse and its legal implications with the maintainer before incorporating it. Publicly accessible does not mean freely reusable. If rights are unclear, do not copy or import the material.
- Present meaningful alternatives, supporting evidence and trade-offs before consequential decisions. Obtain agreement before committing to material architecture, dependency, licensing or scope changes. Scale research and discussion to uncertainty and risk; routine, agreed work needs no ceremony.

## 3. Diagnose before patching

- State the observed failure, expected behaviour and violated invariant in framework-independent terms. Separate observations from hypotheses; earlier agent conclusions are not evidence.
- Classify the problem before tracing implementation details. Consider how conventional editors, compositors, compilers, databases or operating systems handle the same class of failure. Familiar patterns include double buffering, atomic publication, single ownership, invalidation, coordinate transforms and stale-result rejection. Use them only when warranted.
- Reproduce the smallest representative failure and locate the earliest boundary where expected and actual behaviour diverge. Run an experiment that can disprove the leading hypothesis. Predict the observable effect of each fix and change one causal mechanism at a time where practical.
- After two distinct failed repairs, or recurrence of the same symptom, stop extending the current approach. Revisit the original evidence, state what has been ruled out, test an alternative model and discuss architectural changes before proceeding. Reset sooner if the evidence contradicts the diagnosis. Repeated attempts under the same unsupported assumption are not progress.
- Remove your own unsuccessful patches and temporary diagnostics; preserve user work. If a hypothesis cannot be tested, report the blocker. Reconsider ownership and invariants before expanding a fix across layers.

## 4. Make the smallest complete change

Prefer, in order: eliminating the need for code; reusing an existing project mechanism; using a platform or standard-library feature; using an existing dependency; or writing the simplest readable implementation. Stop at the first option that meets the entire contract and relevant edge cases.

Inspect callers before changing shared behaviour. Fix the cause once at its owning boundary. Avoid gratuitous abstractions, wrappers, flags, dependencies, conversions and parallel state machines. Preserve validation, error handling, accessibility, security and data integrity. A patch that conceals a failure is not a small solution. Document intentional limitations and when they must be removed.

## 5. Protect Lineae's contracts

Verify the active implementation and documentation before assuming any path or engine guarantees these contracts.

- **Source:** Preserve native `.tex` and unsupported constructs wherever the contract permits. Never silently discard content or change its meaning. Test round-tripping and undo when editing semantics change.
- **Editing:** Identify authoritative owners of document state, selection, input and history. In ProseMirror-based paths, use existing transactions and history rather than parallel mechanisms. Keep derived views reconstructible. Test cursor, selection, IME and undo/redo as relevant.
- **Typesetting:** Compiled TeX is the reference for final visual fidelity. Approximations must not silently become authoritative. Keep engine capabilities and fallbacks explicit; fallback success does not prove native-path success.
- **Presentation:** Distinguish document, layout and transition correctness. Keep the last valid presentation until a compatible replacement is ready; publish complete visible units at the appropriate boundary. Coordinate presentation with hit-testing and selection, reject obsolete results, and represent staleness accurately when it matters. Do not block input waiting for TeX.
- **Performance:** Measure affected paths before and after performance fixes. Reuse unaffected work. Do not conceal correctness problems with polling, blanket rerenders, unbounded caches or extra background work.

## 6. Keep the interface quiet

Every visible element and string must serve a concrete user need: a control, necessary context, meaningful state, actionable feedback or accessibility. Prefer clear layout, conventional controls and established UI patterns to explanatory copy.

Do not add unsolicited onboarding slogans, invitations, redundant labels, tutorial-like filler, decorative badges or narration of internal implementation steps. A welcome prompt such as “Click here to start editing” or routine status text such as “Compile first, render next” adds no value. Do not expose pipeline details merely to demonstrate activity. Show relevant progress, warnings, errors and required actions concisely when they affect the user. Preserve accessible labels and essential guidance. Do not add debug information to the normal interface.

## 7. Verify the actual outcome

- Add a focused regression check for non-trivial fixes. Prefer a test that fails before the fix and passes after it. Exercise the violated contract rather than merely asserting implementation details.
- For flicker, observe the sequence of visible states, not just the final screenshot. Test rapid edits, delayed or failed renders and out-of-order completion where applicable. Do not mask flicker with arbitrary delays, opacity, transitions or retries unless evidence establishes that mechanism as the remedy.
- For editing and layout changes, check representative `.tex` input, source preservation, cursor behaviour, history and compiled-TeX fidelity as applicable. Exercise the relevant engines, platforms and fallbacks; disclose untested paths.
- Run relevant existing checks. For web-source changes, run `npm run build` and verify that the intended server serves the updated bundle (`apps/web/editor.mjs` where applicable). Restart it if necessary and authorised. Work in the intended checkout and branch; do not create unsolicited worktrees or discard user changes. Follow repository contribution rules.

## 8. Report the actual state

Account for every agreed requirement before concluding. A task is complete only when all requirements are satisfied and appropriately verified. Distinguish implemented, built, tested, verified in the target environment, committed, pushed, deployed and released; none implies the next.

Report the cause (or labelled hypothesis), changes, verification evidence and actual delivery state. Explicitly disclose every outstanding requirement, failed attempt still relevant, unresolved defect, skipped check, unverified assumption, material decision made without agreement and known risk. If blocked, state what remains and the smallest useful next step. Never omit incomplete work or claim completion without evidence. Effort, time, tokens and diff size are not evidence of progress.

## 9. Diagnose briefly, then act (for deepseek only)

Once you have identified the root cause and the **minimal** fix, implement the change immediately. Do not keep exploring after you already know what to do, unless you are explicitly asked to explore multiple solutions.

## 10. Editing feature contract (all collaborators)

- Before changing the editing kernel, input rules, serialization, math/image/table/wrapfigure behavior, hoverbars, context menus, ribbon/toolbar actions or keybindings, read [docs/EDITING_FEATURE_CONTRACT.md](docs/EDITING_FEATURE_CONTRACT.md).
- Treat the operation sequences documented there as regression requirements. Run the relevant unit, browser and native XeLaTeX checks and verify that existing sequences still work.
- If a change intentionally alters, replaces or removes a documented behavior, do not silently keep it: report the affected feature, its prior and new behavior, and obtain the user's confirmation before proceeding. Update the contract document and add or extend a focused regression test in the same change.
- Every collaborator and agent is responsible for keeping `docs/EDITING_FEATURE_CONTRACT.md` precise and current with the implemented editing features.

---
Inspired by [Ponytail](https://github.com/DietrichGebert/ponytail) and adapted for [Lineae](https://github.com/AminiamEva/Lineae). See the upstream MIT licence reproduced below.

Source: [AminiamEva/Lineae-AGENTS@ec1b7e1e12f93c0b419cfbb657c6d26d2b9eb249](https://github.com/AminiamEva/Lineae-AGENTS/blob/ec1b7e1e12f93c0b419cfbb657c6d26d2b9eb249/AGENTS.md).

MIT License

Copyright (c) 2026 DietrichGebert
Copyright (c) 2026 AminiamEva

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
