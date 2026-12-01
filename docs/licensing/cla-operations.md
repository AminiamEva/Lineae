# CLA operations

## Active agreement and registry

Version 1.0 uses the frozen Chinese and English texts, commit SHA and two SHA-256 hashes in `.github/cla/config.json`. The workflow checks the live texts on `main` against those exact bytes. See the [contribution guide](../../CONTRIBUTING.md) for the exact signing sentence and immutable agreement links.

The public [live registry](https://github.com/AminiamEva/Lineae/blob/cla-signatures/.github/cla/signatures.json) is `.github/cla/signatures.json` on the dedicated `cla-signatures` branch. The copy on `main` is the three-entry bootstrap snapshot. Preserve every accepted record and the history of both agreement texts. The live registry holds GitHub IDs, logins at signing, original comment references, UTC timestamps and both hashes. Store any supplementary identity or authority evidence privately.

## Registration and verification

1. A new signing comment on an open PR to `main` triggers the registration job. It accepts the exact sentence from the current agreement, from a human GitHub account identified as the PR author or a commit author/co-author. It reads the comment again through GitHub, compares the immutable account ID and UTC timestamps, and checks the GraphQL edit history. Whitespace, quotations and edited comments are ineligible.
2. The writer appends to the live registry using the expected branch-head SHA. On a concurrent append it reloads the latest registry and retries. Replaying a comment or re-signing while an existing record remains valid does not add an entry. A fresh valid comment can replace invalid evidence for verification while the older record remains in history.
3. Registration rechecks open PRs targeting `main` in the same workflow run. This also works when a commit made with the built-in Actions token triggers no new push workflow. A registry comment edit or deletion rechecks affected open PRs. Verification reads original evidence again and publishes `cla/verified` on the current head. PRs sharing a head SHA are evaluated together.
4. For a PR with missing signatures, the workflow posts one prompt per agreement version and hash. `/cla check` retries verification. A maintainer can dispatch the workflow on `main` with `pr`, optionally an original `comment_id` on that open PR to retry registration, or `recheck_all` to revalidate after a manual registry repair.

## Permissions and branch protection

The workflow checks out only trusted `main`, uses GitHub API metadata, and never checks out or executes PR content. The registration job alone has contents-write permission and its mutation writes one fixed file on `cla-signatures`. The verification job alone writes commit statuses. The prompt job alone writes issue comments. The automation uses the built-in Actions token. Keep workflow credentials out of the checkout and keep `main` protected.

Seed `cla-signatures` from a trusted `main` commit containing the current bootstrap records. Protect the registry branch against deletion and non-fast-forward updates. Allow the repository's Actions token to append normal commits there. The main-branch requirement to use a PR for non-bypass actors should continue to apply to `main`; the registry branch does not need a main-branch bypass or a maintainer credential. If an additional rule blocks the writer, inspect the run and correct the rule on the registry branch or have a maintainer record independently verified evidence there, then revalidate. Keep historical evidence intact.

The existing main merge rules stay in effect. Before making `cla/verified` required, test unsigned, signed, edited/deleted evidence, co-author, unassociated author and updated-head cases on real PRs, including a fork. Revalidate existing open PRs before enabling enforcement. If required, select the head-SHA context `cla/verified` and its GitHub Actions source, where offered.

## Manual review

Use the `cla:manual-review` label when a maintainer needs to review identity, capacity, institutional rights, excluded material or provenance. This blocks verification until the review is cleared. Unassociated commit authors also require review. Correct attribution on the PR where possible. The automation creates no waiver for an unidentified contributor, a bot or a third-party rights claim. Any exceptional merge under the repository's existing owner bypass requires a separately documented maintainer decision and review of the evidence. Do not create or relabel a registry entry to stand in for that decision.

An edited, deleted or unavailable signature cannot establish the automated check. Ask the contributor to post a fresh, exact comment if the earlier evidence is invalid. Keep private proof out of Git and public comments. The signing comment records assent through a GitHub account. It does not verify legal identity or authority.

## Revising the agreement

Review and announce material amendments, notify existing contributors, and obtain renewed express assent as required by the agreement. Preserve the old records and grant history. Commit both agreement texts, calculate their raw SHA-256 hashes with `sha256sum CLA.zh-CN.md CLA.md`, and record the new version, immutable commit, both hashes and UTC activation timestamp in the configuration. Coordinate the new live registry version and update the contribution guide, bootstrap data and tests. Recheck open PRs after activation. Historical commercial relicensing requires separate rights-holder and provenance review.
