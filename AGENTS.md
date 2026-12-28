# Plan B Extensions Working Rules

An Obsidian plugin. [README.md](README.md) describes its features and how to build it.

- Keep machine-specific paths out of the repository. Local settings belong in the gitignored `.env`.
- `src/core/` must not import from `obsidian`.
- Edit styles in `src/core/directives.css`. The build overwrites `obsidian/styles.css`.
- Update the README when a change affects what users see.
- Run `yarn typecheck`, `yarn test` and `yarn build` before committing.
- Do not tag, push or release without explicit authorization.

## Versions

Versions come from Git tags named `<major>.<minor>.<patch>[-suffix]`, with no `v`, computed by
[tools/compute-version.sh](tools/compute-version.sh). The build writes the result into
`obsidian/dist/manifest.json`, and CI and the release workflow use the same script.
`tools/compute-version.sh --explain` shows how a version was chosen. Obsidian downloads a
release from the tag that equals the manifest version, which is why tags have no `v`. Older tags
such as `v0.1.0` still count.

- A tagged commit uses its tag. If it has several, the greatest release tag (no suffix) wins,
  then the greatest suffixed tag.
- An untagged commit uses the greatest tag before it. A `-dev` tag is used as is. For any other
  tag, the patch number goes up by one and `-dev` is added, so commits after `0.2.2` build as
  `0.2.3-dev`.
- With no tags at all, the version is `0.0.1-dev`.

The versions in `package.json` and `manifest.json` name the release being worked on.
Don't edit them by hand; `tools/changelog.sh reset` sets them.

## Changelog

[CHANGELOG.md](CHANGELOG.md) holds the notes for the next release only. Its header names the
version (`# Changelog for 0.2.3`), and everything below it except HTML comments becomes the
GitHub release notes. Add an entry in the same commit as any change users will notice, under
`## Added`, `## Changed`, `## Removed` or `## Fixed`.

## CI

[ci.yml](.github/workflows/ci.yml) runs the `Build and Test` job for pushes and pull requests to
`main` and `develop`, and for version tags. Pushing a version tag that doesn't end in `-dev` also creates
a draft GitHub release with the built plugin and the changelog notes.

## Releasing

1. Merge the work into `develop` and wait for CI to pass.
2. Tag that commit `<version>`, such as `0.1.1`, matching the changelog header, and push the tag.
3. When CI passes for the tag, check the draft release.
4. Run the **Release** workflow with the tag. It refuses `-dev` tags, tags that would build as a
   different version, empty release notes, and commits that CI hasn't passed. Otherwise it
   fast-forwards `main`, creates `release/<tag>`, rebuilds, and publishes the release.
5. On `develop`, start the next version:

   ```bash
   tools/changelog.sh reset
   ```

   This empties the changelog and sets the version in its header, `package.json` and
   `manifest.json` to the released version + 0.0.1. Pass a version to use a different
   one, such as `tools/changelog.sh reset 0.2.0`.
6. Commit the result, tag that commit `<next>-dev`, such as `0.1.2-dev`, and push both.
