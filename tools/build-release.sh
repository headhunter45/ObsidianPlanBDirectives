#!/usr/bin/env bash
# Builds the plugin and collects the files for a GitHub release in release/:
#   main.js, manifest.json, styles.css    what Obsidian and BRAT download
#   <plugin id>-<version>.zip             the same files in a folder, for installing by hand
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
yarn build

id="$(node -p 'require("./obsidian/dist/manifest.json").id')"
version="$(node -p 'require("./obsidian/dist/manifest.json").version')"

rm -rf release
mkdir -p "release/$id"
cp obsidian/dist/main.js obsidian/dist/manifest.json obsidian/dist/styles.css "release/$id/"
(cd release && zip -qr "$id-$version.zip" "$id" && mv "$id"/* . && rmdir "$id")

echo "Release files for $version:"
ls -1 release
