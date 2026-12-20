#!/usr/bin/env bash
set -euo pipefail

site_root=$1
theme=assets/brand/theme.css
if [[ ! "apps/web/$theme" -ef "$site_root/$theme" ]]; then
  install -D "apps/web/$theme" "$site_root/$theme"
fi
mkdir -p "$site_root/homepage" "$site_root/donate"
cp -R app/index.html app/assets app/src "$site_root/homepage/"
cp app/donate/index.html "$site_root/donate/index.html"
cp app/registration/beian.png "$site_root/beian.png"
cp app/search/favicon-96x96.png "$site_root/favicon-96x96.png"
cp app/registration/footer.css "$site_root/site-registration.css"
mkdir -p "$site_root/docs"
cp -R app/docs/. "$site_root/docs/"
node scripts/ci/stage-command-catalogue.mjs "$site_root/docs/commands-3a.json"

for source in supported-commands command-catalog math-symbols; do
  asset="latex/$source.mjs"
  if [[ ! "apps/web/$asset" -ef "$site_root/$asset" ]]; then
    install -D "apps/web/$asset" "$site_root/$asset"
  fi
done

for page in homepage donate docs docs/supported-commands; do
  html="$site_root/$page/index.html"
  sed -i -E "s#((href|src)=\"(\.\.?/|/homepage/)(src/)?((preferences|locales|main)\.js|command-search\.mjs|(site-chrome|homepage|donate|documentation)\.css))\"#\1?v=${GITHUB_SHA}\"#g" "$html"
  sed -i "s|href=\"/$theme\"|href=\"/$theme?v=${GITHUB_SHA}\"|" "$html"
  sed -i '/<!-- Site registration -->/r app/registration/footer.html' "$html"
  sed -i "/<\/head>/i\\  <link rel=\"stylesheet\" href=\"/site-registration.css?v=${GITHUB_SHA}\">" "$html"
done
python3 app/search/render-english.py "$site_root"
