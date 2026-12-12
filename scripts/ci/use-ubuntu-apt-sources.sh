#!/usr/bin/env bash
set -euo pipefail
# GitHub's Ubuntu 22.04 image uses sources.list, while 24.04 uses deb822.
# Both provide all system packages needed by the browser and desktop jobs.
if [[ -s /etc/apt/sources.list.d/ubuntu.sources ]]; then
  ubuntu_sources=sources.list.d/ubuntu.sources
else
  ubuntu_sources=sources.list
  grep -Eq '^[[:space:]]*deb[[:space:]]' /etc/apt/sources.list
fi
printf 'Dir::Etc::sourcelist "%s";\nDir::Etc::sourceparts "-";\n' "$ubuntu_sources" |
  sudo tee /etc/apt/apt.conf.d/99lineae-ubuntu-sources >/dev/null
