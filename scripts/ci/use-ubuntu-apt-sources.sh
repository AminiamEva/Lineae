#!/usr/bin/env bash
set -euo pipefail
# Browser and Tauri system dependencies come from Ubuntu. Hosted images also
# enable third-party feeds whose availability is unrelated to these packages.
test -s /etc/apt/sources.list.d/ubuntu.sources
printf '%s\n' 'Dir::Etc::sourcelist "sources.list.d/ubuntu.sources";' 'Dir::Etc::sourceparts "-";' |
  sudo tee /etc/apt/apt.conf.d/99lineae-ubuntu-sources >/dev/null
