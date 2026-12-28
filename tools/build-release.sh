#!/usr/bin/env bash
# Builds both plugins and collects the files for a GitHub release in release/:
#   main.js, manifest.json, styles.css    the Obsidian plugin, as Obsidian and BRAT download it
#   <plugin id>-<version>.zip             the same files in a folder, for installing in Obsidian by hand
#   <NextWiki id>-nextwiki-<version>.zip  the NextWiki plugin, for occ nextwiki:plugin:install
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
yarn build

id="$(node -p 'require("./obsidian/dist/manifest.json").id')"
version="$(node -p 'require("./obsidian/dist/manifest.json").version')"
nextwiki_id="$(node -p 'require("./nextwiki/dist/manifest.json").id')-nextwiki"
nextwiki_version="$(node -p 'require("./nextwiki/dist/manifest.json").version')"
if [[ "$nextwiki_version" != "$version" ]]; then
  echo "The NextWiki build is version $nextwiki_version but the Obsidian build is $version." >&2
  exit 1
fi

rm -rf release
mkdir -p "release/$id" "release/$nextwiki_id"
cp obsidian/dist/main.js obsidian/dist/manifest.json obsidian/dist/styles.css "release/$id/"
cp nextwiki/dist/main.js nextwiki/dist/manifest.json nextwiki/dist/styles.css "release/$nextwiki_id/"
(
  cd release
  zip -qr "$id-$version.zip" "$id"
  zip -qr "$nextwiki_id-$version.zip" "$nextwiki_id"
  mv "$id"/* .
  rm -r "$id" "$nextwiki_id"
)

echo "Release files for $version:"
ls -1 release
