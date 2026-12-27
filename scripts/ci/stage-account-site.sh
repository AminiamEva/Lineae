#!/usr/bin/env bash
set -euo pipefail

# Keep the private site separate from the editor and public Pages builds.
site=${1:?Pass a dedicated account site output directory}
export GITHUB_SHA=${GITHUB_SHA:-$(git rev-parse --short HEAD)}
bash scripts/ci/stage-homepage.sh "$site"
install -D apps/web/assets/brand/lineae-logo.png "$site/assets/brand/lineae-logo.png"
mkdir -p "$site/account"
cp app/account/* "$site/account/"
python3 - "$site" <<'PY'
from pathlib import Path
import sys

site = Path(sys.argv[1])
actions = Path("app/src/site-actions.html").read_text(encoding="utf8")
start = actions.index('<a class="icon-btn" href="https://github.com/AminiamEva/Lineae"')
github = actions[start:actions.index("</a>", start) + 4].replace(' data-i18n-aria="aria.github"', '')
homepage = (site / "homepage/index.html").read_text(encoding="utf8")
header = homepage[homepage.index('<header class="site-head">'):homepage.index('</header>') + len('</header>')]
header = header.replace('href="#top"', 'href="/homepage/"').replace('href="#', 'href="/homepage/#')
login = site / "account/login.html"
login.write_text(login.read_text(encoding="utf8").replace("<!-- Shared site header -->", header), encoding="utf8")

for name in ("homepage", "en/homepage"):
    page = site / name / "index.html"
    html = page.read_text(encoding="utf8")
    start = html.index('<div class="hero-cta">')
    end = html.index("</div>", start)
    html = html[:start] + f'''<div class="hero-cta" lang="en" style="align-items:center">
        <a class="btn solid" href="https://lineae.aminiam.com/">Demo</a>
        <a class="btn" href="/register">Sign Up</a>
        <a class="btn" href="/login">Login</a>
        <a class="btn" href="/donate">Donate</a>
        {github}
      ''' + html[end:]
    page.write_text(html, encoding="utf8")
PY
