# CI delivery policy

- PRs compare their changes with the merge base. On `main`, delivery compares
  against a successfully validated ancestor from this coordinator. If the
  Actions API cannot confirm one, the workflow selects full validation.
  A newer `main` push can cancel an older run without losing its unverified changes.
- The automatic desktop preview still requires Web, native, macOS, and Windows
  validation. Pages uses its own Web and promotional checks. A version tag
  requires the CI Gate, including native validation and all three platform builds.
  Manual Windows checks and packaging do not publish releases.
