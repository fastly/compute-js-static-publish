---
name: release-and-port
description: Use when you tag or publish a release of this package, change the release workflow, or port changes between the `v7` or `v8.0` branch and `main`.
---

# Release and port

- `.github/workflows/ci-release.yaml` publishes a release when a `v*` tag is pushed. It uses the reusable workflows in `fastly/devex-reusable-workflows` (npm trusted publishing, and GitHub Packages). The first prerelease identifier becomes the npm dist-tag (`v8.0.0-beta.9` gives `beta`). A tag runs the workflow file in the tagged commit. Thus workflow changes must be on the branch that you tag.
- A tag without a prerelease part (for example `v8.0.0`) gets the dist-tag `latest`. The workflow on `v7` changes `latest` to `latest-v7`, and the workflow on `v8.0` changes it to `latest-v8.0`. Thus a stable release from one of these branches does not move `latest`. A prerelease tag on them still gets its prerelease identifier as the dist-tag. npm does not accept a dist-tag that is a SemVer range, such as `v7` or `8.0`, so these tags start with `latest-`.
- To release v8 from `main` (each PR to `main` needs an approval):
   1. Make a branch `release/v<version>` (for example `release/v8.0.1`) from `main`.
   2. In that branch, set the version in `package.json` and `package-lock.json`. In `CHANGELOG.md`, move the `[unreleased]` entries to a new version section with the date, and update the compare links at the end of the file. A version section compares with the previous release, not with its betas, and its entries do not build on each other. Remove fixes for bugs that only a beta of this version had.
   3. Push the branch, and open a PR to `main`.
   4. After the approval, tag the head commit of the PR (for example `v8.0.1`), and push the tag. Do not add commits to the branch after the tag.
   5. Merge the PR. The repository allows only merge commits, so the tagged commit is in the history of `main`. Then delete the branch.
   6. Some minutes after the release workflow is complete, check the dist-tags with `npm view @fastly/compute-js-static-publish dist-tags`. A new version can take some minutes to show on npm.
   7. Make the GitHub release page of the version (see below).
- To tag a prerelease from a development branch (for example `8.1.0-beta.1` from `dev/8.1`): make a version commit on that branch, tag it, and push the branch and the tag. When you merge `main` into the development branch later, keep the prerelease version in `package.json` and `package-lock.json`.
- To tag a prerelease (a beta or an RC) from work that is not merged yet, for example the top of a PR stack: make a version commit on top of that branch (it changes only `package.json` and `package-lock.json`), tag that commit (for example `v8.1.0-beta.1`), and push only the tag. No branch contains the version commit, so it is in no PR and does not go into `main`. `ci-release.yaml` checks that `package.json` in the tagged commit has the version from the tag name, so the version commit is necessary. The version goes into `main` only with the final release's version commit. Example: `v8.0.0-rc.1` (commit `b027785`), on top of the branch of #99.
- A prerelease of a large minor version with PRs that are not merged yet (for example 8.1 betas) comes from a branch `beta/<version>` (for example `beta/8.1`). The branch is temporary: make it again from the development branch for each prerelease, and never merge it.
   1. Make the branch from the development branch (`git switch -C beta/8.1 origin/dev/8.1`).
   2. Merge the top of the PR stack, then the other PRs for the prerelease. `git rerere` (on in this repository) uses the conflict resolutions of the last prerelease again. Check each file that it resolves.
   3. Make the version commit: `npm version 8.1.0-beta.2 --no-git-tag-version`, then `node scripts/prerelease-docs.mjs beta beta/8.1`. The script gives the npx commands of the docs the dist-tag (`npx @fastly/compute-js-static-publish@beta`), and points the links to this repository at the branch. Commit `package.json`, `package-lock.json`, and the changed docs.
   4. Run the unit tests and the e2e tests, push the branch (a force push after the first prerelease), then tag the version commit and push the tag.
- To release v7, push one commit to the `v7` branch that sets the version in `package.json` and `package-lock.json`, and moves the `[unreleased]` entries of `CHANGELOG.md` to a new version section. Update the compare links at the end of `CHANGELOG.md`. Then tag this commit (for example `v7.0.9`) and push the tag. An 8.0.x release after 8.1.0 is the same, on the `v8.0` branch (for example `v8.0.4`).
- Each stable release (not a prerelease) gets a GitHub release page, after its release workflow is complete:
   1. Write the notes in a file, in three parts:
      - One line of introduction, for example "A patch release for 8.1.", or a short summary for a minor or a major release.
      - The section of the version from `CHANGELOG.md` in the tag, from its first `###` heading, without changes. Change only the links to `blob/main/` to `blob/v<version>/`, so that they show the docs of the release.
      - The line `**Full changelog**: https://github.com/fastly/compute-js-static-publish/compare/v<previous>...v<version>`.
   2. Make the page: `gh release create v<version> --verify-tag --title v<version> --notes-file <file>`. Add `--latest` for a release from `main`. Add `--latest=false` for a release from `v7` or `v8.0`, so that GitHub does not mark an old version as the latest release.
   3. GitHub gives the page the date on which you make it, and this date cannot be changed. If the page is made after the day of the release, put `Released on <date>.` as the first line of the notes, with the date from the heading of the section.
- `prepublishOnly` copies the full `README.md` to `DOCUMENTATION.md`, then replaces `README.md` with `README.short.md`. Thus `README.short.md` is the README on npm, the full README is the README on GitHub, and the package has the full README as `DOCUMENTATION.md`. Git ignores `DOCUMENTATION.md`.
- To find changes to port between `v7` and `main`, use `git cherry -v origin/v7 origin/main`. This command shows manual ports as missing, so compare the content. Some differences are intentional: `package.json`, the tsconfigs, and much of `src` (v8 has a separate CLI and server build, and storage providers).
- `CHANGELOG.md` in each branch records only the releases of that branch's major version. Do not copy a release of an older major (for example 7.0.8 from `v7`) into the `CHANGELOG.md` of a newer branch. The `CHANGELOG.md` of `main` says that it does not list v7 releases after 7.0.8 or v6 releases after 6.3.0. When a new major merges into `main`, update that note for the major that becomes old.
