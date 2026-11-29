# CLA operations

## Current deployment

Version 1.0 is published with the maintainer's confirmed legal name and contact email. The verification workflow is enabled; mandatory merge enforcement remains pending end-to-end testing. The text has not been independently reviewed by legal counsel.

This repository uses no external CLA service, PAT, private server or database. The public signature registry contains only public GitHub identifiers and evidence links/IDs, never real names or private email. Private authority documents should be obtained separately and not committed.

## Publishing or revising a fixed agreement

1. Review both agreement texts and any proposed amendment, including whether additional written identity verification is needed. Announce changes and notify previous contributors. Material amendments require renewed express assent; preserve existing grants and records.
2. Commit both texts, record the exact 40-character commit SHA, and calculate SHA-256 of the raw bytes of each file (`sha256sum CLA.zh-CN.md CLA.md`). Set agreement_commit, sha256_zh, sha256_en and active=true in `.github/cla/config.json`. The workflow checks both frozen and current texts. Change the version for material changes and preserve old texts and records in Git history; reset the current version registry when necessary.
3. Publish the exact signature phrase (replace HASH with the actual Chinese-text SHA-256): `I have read and agree to the Lineae CLA v1.0 (SHA-256: HASH).` Link to both files using the fixed agreement commit. Explain that the signature covers past and future qualifying contributions, that the comment and registry are public, and that there is no automatic compensation.
4. For each signer, independently verify their GitHub account, exact unedited comment, timestamp and authority. Add a registry object with keys github_id (integer), github_login, comment_id (integer), comment_url, signed_at (the original API created_at timestamp), sha256_zh, sha256_en. A maintainer review is mandatory; the workflow never writes the registry itself. Preserve copies of the versioned texts and original signature evidence securely, including any private supplementary proof, consistent with applicable data protection duties.
5. In an actual fork PR, test unsigned, signed, co-authored, unassociated and updated-head cases; use `/cla check` or manual dispatch after recording a signature. Verify the `cla/verified` commit status attaches to the current head. Only after successful tests, in Settings > Rules > Rulesets, add that exact required status check for main (select the expected GitHub Actions source where offered). Preserve the owner's intentional bypass for direct commits. Do not require the workflow job name instead of the head-SHA status context.
6. For existing open PRs, trigger the check manually before enforcing the rule. Do not retroactively mark an unsigned contribution as signed. For historical commercial relicensing, perform separate rights-holder and provenance review.

## Trust boundary

The workflow runs on GitHub-hosted runners, reads only trusted main configuration and GitHub API metadata, and never checks out or executes PR code. It requires only read permissions for contents, pull requests and issues, plus commit-status write permission. Missing or unassociated authors fail closed once active. No CI workflow can establish legal authorship solely from Git commit metadata. Protect agreement and registry modifications from unreviewed changes.

GitHub's status checks can block merging, not establish legal validity. Comment signatures are evidence of assent, not identity verification or reliable electronic signatures by themselves. Keep legal review and manual provenance review separate from the automation.
