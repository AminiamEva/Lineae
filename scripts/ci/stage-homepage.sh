#!/usr/bin/env bash
set -euo pipefail

site_root=$1
mkdir -p "$site_root/homepage" "$site_root/donate"
cp -R app/index.html app/assets app/src "$site_root/homepage/"
cp app/donate/index.html "$site_root/donate/index.html"
cp app/registration/beian.png "$site_root/beian.png"
cp app/registration/footer.css "$site_root/site-registration.css"
mkdir -p "$site_root/docs/documentation"
cp -R docs/documentation/. "$site_root/docs/documentation/"

homepage="$site_root/homepage/index.html"
sed -i "s|./src/locales.js|./src/locales.js?v=${GITHUB_SHA}|; s|./src/main.js|./src/main.js?v=${GITHUB_SHA}|; s|./src/homepage.css|./src/homepage.css?v=${GITHUB_SHA}|" "$homepage"
sed -i '/<!-- Site registration -->/r app/registration/footer.html' "$homepage"
sed -i "/<\/head>/i\\  <link rel=\"stylesheet\" href=\"/site-registration.css?v=${GITHUB_SHA}\">" "$homepage"

donate="$site_root/donate/index.html"
sed -i "s|/homepage/src/locales.js|/homepage/src/locales.js?v=${GITHUB_SHA}|; s|/homepage/src/main.js|/homepage/src/main.js?v=${GITHUB_SHA}|; s|/homepage/src/homepage.css|/homepage/src/homepage.css?v=${GITHUB_SHA}|; s|/homepage/src/donate.css|/homepage/src/donate.css?v=${GITHUB_SHA}|" "$donate"
sed -i '/<!-- Site registration -->/r app/registration/footer.html' "$donate"
sed -i "/<\/head>/i\\  <link rel=\"stylesheet\" href=\"/site-registration.css?v=${GITHUB_SHA}\">" "$donate"

docs="$site_root/docs/documentation/index.html"
sed -i "s|./documentation.css|./documentation.css?v=${GITHUB_SHA}|" "$docs"
sed -i '/<!-- Site registration -->/r app/registration/footer.html' "$docs"
sed -i "/<\/head>/i\\  <link rel=\"stylesheet\" href=\"/site-registration.css?v=${GITHUB_SHA}\">" "$docs"
