---
name: release-and-port
description: Use when you tag or publish a release of this package (stable or prerelease), make its GitHub release page, change the release workflow, or port changes between an old version branch (`v7`, `v8.0`) and `main`.
---

# Release and port

This file tells how to release `@fastly/compute-js-static-publish` and how to port changes between branches. It is for people and for coding agents.

In this file, `<version>` is a version without `v`, for example `8.1.1`. A tag is `v<version>`, for example `v8.1.1`.

## How a release is published

- `.github/workflows/ci-release.yaml` publishes the package when a tag `v*` is pushed. It publishes to npm (with npm trusted publishing) and to GitHub Packages, with the reusable workflows of `fastly/devex-reusable-workflows`.
- The workflow checks that `package.json` in the tagged commit has the version of the tag name. Thus each tag needs a version commit.
- A tag runs the workflow file in the tagged commit, not the file in `main`. Thus a change to the workflow must be on the branch that you tag.

## Dist-tags

- A tag without a prerelease part (for example `v8.1.1`) gets the npm dist-tag `latest`.
- A prerelease tag gets its first prerelease identifier as the dist-tag: `v8.1.0-beta.9` gets `beta`, and `v8.0.3-rc.2` gets `rc`.
- One dist-tag points to one line of versions. While a dist-tag is in use for one line, do not use it for another line. For example, while `beta` was used for the 8.1 betas, the prereleases of 8.0.3 used `rc`.
- On the old version branches, the workflow changes `latest`: on `v7` to `latest-v7`, and on `v8.0` to `latest-v8.0`. Thus a stable release from these branches does not move `latest`. npm does not accept a dist-tag that is a SemVer range (for example `v7` or `8.0`), so these dist-tags start with `latest-`.
- To check the dist-tags: `npm view @fastly/compute-js-static-publish dist-tags`. A new version can take some minutes to show on npm.

## Release a stable version from `main`

Each PR to `main` needs an approval, or a maintainer who merges without one.

1. Make a branch `release/v<version>` from `main`.
2. In that branch:
   - Set the version in `package.json` and `package-lock.json` (`npm version <version> --no-git-tag-version`).
   - In `CHANGELOG.md`, move the entries of `[unreleased]` to a new section `## [<version>] - <date>`, and update the compare links at the end of the file. Follow the rules in [CHANGELOG.md rules](#changelogmd-rules).
3. Run the unit tests (`npm test`) and the e2e tests (`npm run test:e2e`, see `test/README.md`).
4. Push the branch, and open a PR to `main`.
5. When the PR can be merged, tag its head commit `v<version>`, and push the tag. Do this before the merge, and do not add commits to the branch after the tag. Then the tag is on the commit that the PR adds to `main`.
6. Merge the PR. The repository allows only merge commits, so the tagged commit is in the history of `main`. Delete the branch.
7. When the release workflow is complete, check the dist-tags (see [Dist-tags](#dist-tags)).
8. Make the GitHub release page (see [GitHub release page](#github-release-page)), with `--latest`.
9. If a development branch is open (see below), merge `main` into it.

## Release a stable version from an old version branch (`v7`, `v8.0`)

The ruleset of `main` ("Require CODEOWNERS Review") applies only to the default branch, so a release from these branches needs no PR.

1. Push one commit to the branch. It sets the version in `package.json` and `package-lock.json`, moves the entries of `[unreleased]` in `CHANGELOG.md` to a new version section, and updates the compare links at the end of the file.
2. Tag this commit (for example `v7.0.9` or `v8.0.4`), and push the tag.
3. When the release workflow is complete, check the dist-tags. The release gets `latest-v7` or `latest-v8.0`, not `latest`.
4. Make the GitHub release page, with `--latest=false`.

## Prereleases (betas and release candidates)

A prerelease gets no GitHub release page.

### From a development branch

The next major version (for example `v9`), or a large minor version (for example 8.1), can get a development branch `dev/<version>` (for example `dev/8.1`). `CLAUDE.md` has the rules for this branch.

1. Make a version commit on the development branch (for example `8.1.0-beta.1`).
2. Tag it (for example `v8.1.0-beta.1`), and push the branch and the tag.
3. When you merge `main` into the development branch later, keep the prerelease version in `package.json` and `package-lock.json`.

### From work that is not merged

For a prerelease of the top of a PR stack, or of one PR:

1. Make a version commit on top of that branch. It changes only `package.json` and `package-lock.json`.
2. Tag this commit (for example `v8.1.0-beta.1`), and push only the tag. Do not push the version commit to a branch.

No branch has the version commit, so it is in no PR, and it does not go into `main`. The version goes into `main` only with the version commit of the stable release.

### From a temporary branch with several PRs

A prerelease of a large minor version, with PRs that are not merged yet, comes from a temporary branch `beta/<version>` (for example `beta/8.1`). Make the branch again for each prerelease, and never merge it.

1. Make the branch from the development branch: `git switch -C beta/<version> origin/dev/<version>`.
2. Merge the top of the PR stack, then the other PRs of the prerelease. `git rerere` (on in this repository) uses the conflict resolutions of the last prerelease again. Examine each file that it resolves.
3. Make the version commit:
   1. `npm version <prerelease version> --no-git-tag-version` (for example `8.1.0-beta.2`).
   2. `node scripts/prerelease-docs.mjs <dist-tag> <branch>` (for example `node scripts/prerelease-docs.mjs beta beta/8.1`). The script adds the dist-tag to the `npx` and `npm install` commands of the docs (`npx @fastly/compute-js-static-publish@beta`), and points the links to this repository at the branch.
   3. Commit `package.json`, `package-lock.json`, and the changed docs.
4. Run the unit tests and the e2e tests.
5. Push the branch. After the first prerelease, this is a force push.
6. Tag the version commit, and push the tag.

## GitHub release page

Each stable release (not a prerelease) gets a GitHub release page, when its release workflow is complete.

1. Write the notes in a file, in three parts:
   - One line of introduction, for example "A patch release for 8.1.", or a short summary for a minor or a major release.
   - The section of the version from `CHANGELOG.md` in the tag, from its first `###` heading, without changes. Change only the links to `blob/main/` to `blob/v<version>/`, so that they show the docs of the release.
   - The line `**Full changelog**: https://github.com/fastly/compute-js-static-publish/compare/v<previous version>...v<version>`.
2. Make the page: `gh release create v<version> --verify-tag --title v<version> --notes-file <file>`.
   - For a release from `main`, add `--latest`.
   - For a release from `v7` or `v8.0`, add `--latest=false`, so that GitHub does not mark an old version as the latest release.
3. GitHub gives the page the date on which you make it, and this date cannot be changed. If you make the page after the day of the release, put `Released on <date>.` as the first line of the notes, with the date from the heading of the section.

## CHANGELOG.md rules

- A version section compares with the previous stable release, not with the prereleases of this version. Its entries do not build on each other.
- Do not put fixes for bugs that only a prerelease of this version had.
- `CHANGELOG.md` in each branch records only the releases of the major version of that branch. Do not copy a release of an older major version (for example 7.0.8 from `v7`) into the `CHANGELOG.md` of a newer branch. The `CHANGELOG.md` of `main` says that it does not list the v7 releases after 7.0.8 or the v6 releases after 6.3.0. When a new major version merges into `main`, update that note for the major version that becomes old.

## The README on npm

`prepublishOnly` copies the full `README.md` to `DOCUMENTATION.md`, and then replaces `README.md` with `README.short.md`. Thus:

- `README.short.md` is the README on npm.
- The full `README.md` is the README on GitHub, and the package has it as `DOCUMENTATION.md`.
- Git ignores `DOCUMENTATION.md`.

## Port changes between an old version branch and `main`

1. To find the changes to port, use `git cherry -v origin/<branch> origin/main` (for example `origin/v7`).
2. `git cherry` shows a change that was ported by hand as missing. Thus compare the content, not only the list.
3. Some differences are intentional. For example, between `v7` and `main`: `package.json`, the tsconfigs, and much of `src` (v8 has separate CLI and server builds, and storage providers).
