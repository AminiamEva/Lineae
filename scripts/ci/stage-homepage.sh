#!/usr/bin/env bash
set -euo pipefail

site_root=$1
mkdir -p "$site_root/homepage"
cp -R app/index.html app/assets app/src "$site_root/homepage/"
cp app/registration/beian.png "$site_root/beian.png"
cp app/registration/footer.css "$site_root/site-registration.css"

homepage="$site_root/homepage/index.html"
sed -i "s|./src/locales.js|./src/locales.js?v=${GITHUB_SHA}|; s|./src/main.js|./src/main.js?v=${GITHUB_SHA}|" "$homepage"
sed -i '/<!-- Site registration -->/r app/registration/footer.html' "$homepage"
sed -i "/<\/head>/i\\  <link rel=\"stylesheet\" href=\"/site-registration.css?v=${GITHUB_SHA}\">" "$homepage"
