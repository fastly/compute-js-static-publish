/*
 * Copyright Fastly, Inc.
 * Licensed under the MIT license. See LICENSE file for details.
 */

import child_process from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { type OptionDefinition } from 'command-line-args';

import { generateApp } from '../scaffold/generate-app.js';
import { managedAppConfig, writeManagedAppFiles } from '../../managed/app.js';
import { loadManagedProject } from '../../managed/command-helpers.js';
import { findNonDataPaths, isScaffoldedPublishContent, renderPublishContentConfig } from '../../managed/eject.js';
import { THIS_PACKAGE, readTemplateLockfile } from '../../managed/lockfile.js';
import { parseCommandLine } from '../../util/args.js';
import { detectProjectMode } from '../../util/config.js';
import { rootRelative } from '../../util/files.js';
import { fail, recordFailure } from '../../util/output.js';
import { cliCommand, getOwnVersion } from '../../util/package.js';
import { MANAGED_APP_DIR, RC_FILE_NAME } from '../../../models/config/static-publish-project.js';
import { projectFileName } from '../../util/project-file-lookup.js';

// An environment variable for the tests of this package only. The tests run a
// version that is not on npm, so they give here the spec of this package for
// the ejected app. eject shows a warning when it is set.
const PACKAGE_SPEC_ENV = 'CJSP_TEST_ONLY_EJECT_PACKAGE_SPEC';

function help() {
  console.log(`\

Usage:
  ${cliCommand()} eject [options]

Description:
  Converts a managed project into an ejected app, which you own and change:
  - Writes the app that deploy would deploy into ./compute-js (or --dir).
  - Splits ${projectFileName()} into ${RC_FILE_NAME} and
    publish-content.config.js in that directory, with the paths written again
    so that they point at the same directories. Then deletes ${projectFileName()}.
  - Pins this package to the version that runs: "^<version>" in package.json,
    exactly <version> in package-lock.json (one 'npm install', which needs the
    npm registry). The version must be published on npm.

  Eject can copy publishContent only if it is data. If it has functions or
  regular expressions (for example assetInclusionTest), eject stops.

Options:
  --dir=<dir>                      The directory of the ejected app. Default: ./compute-js
  --force                          Write into the directory also if it exists.
  --fastly-service-id=<id>         Written as service_id into fastly.toml. Default:
                                   FASTLY_SERVICE_ID, then managed.serviceId.

Global Options:
  -h, --help                       Show this help message and exit.
`);
}

// True if dir is a directory in parent (not parent itself).
function isInside(dir: string, parent: string): boolean {
  const relative = path.relative(parent, dir);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

function isSameOrInside(dir: string, parent: string): boolean {
  return dir === parent || isInside(dir, parent);
}

function isPublished(version: string): boolean {
  const result = child_process.spawnSync('npm', [ 'view', `${THIS_PACKAGE}@${version}`, 'version' ], { encoding: 'utf-8' });
  return result.status === 0 && result.stdout.trim() === version;
}

export async function action(actionArgs: string[]) {

  const optionDefinitions: OptionDefinition[] = [
    { name: 'dir', type: String },
    { name: 'force', type: Boolean },
    { name: 'fastly-service-id', type: String },
  ];
  const parsed = parseCommandLine(actionArgs, optionDefinitions);
  if (parsed.needHelp) {
    if (parsed.error != null) {
      console.error(String(parsed.error));
      console.error();
      recordFailure('usage', String(parsed.error));
    }
    help();
    return;
  }
  const {
    dir: dirValue,
    force,
    ['fastly-service-id']: fastlyServiceId,
  } = parsed.commandLineOptions;

  if (detectProjectMode() === 'ejected') {
    fail('usage', 'This app is already ejected.');
    return;
  }
  const project = await loadManagedProject('eject', '');
  if (project == null) {
    return;
  }

  const projectDir = path.resolve();
  const projectFile = projectFileName(projectDir);
  const appDir = path.resolve(dirValue ?? './compute-js');
  const workingDir = path.resolve(project.rc.staticPublisherWorkingDir);
  if (!isInside(appDir, projectDir) || isSameOrInside(appDir, path.resolve(MANAGED_APP_DIR))) {
    fail('usage', `--dir must be a directory in the project dir, and not in ${MANAGED_APP_DIR}.`);
    return;
  }
  if (isSameOrInside(appDir, workingDir)) {
    fail('usage', `--dir must not be the working directory (${rootRelative(workingDir)}) or a directory in it. Use another --dir, or change staticPublisherWorkingDir.`);
    return;
  }
  if (fs.existsSync(appDir) && !force) {
    fail('usage', `${rootRelative(appDir)} exists. Use --force to write into it.`);
    return;
  }

  const nonData = findNonDataPaths(project.publishContent);
  if (nonData.length > 0) {
    fail('usage', `Eject cannot copy functions or regular expressions from publishContent: ${nonData.join(', ')}. ` +
      `Remove them from ${projectFile}, eject, and then add them to publish-content.config.js of the ejected app by hand.`);
    return;
  }

  const version = getOwnVersion();
  const testSpec = process.env[PACKAGE_SPEC_ENV];
  if (testSpec == null && !isPublished(version)) {
    fail('version-not-published', `Eject needs a version of ${THIS_PACKAGE} that is published on npm. ${version} is not.`);
    return;
  }
  if (testSpec != null) {
    console.warn(`⚠️ ${PACKAGE_SPEC_ENV} is set (for the tests of this package only): the ejected app gets ${THIS_PACKAGE} ${testSpec}, and the check that ${version} is on npm is skipped.`);
  }
  const packageSpec = testSpec ?? `^${version}`;

  const serviceId = (typeof fastlyServiceId === 'string' && fastlyServiceId !== '' ? fastlyServiceId : undefined) ??
    (process.env.FASTLY_SERVICE_ID || undefined) ??
    project.managed.serviceId;

  const managedConfig = await managedAppConfig(projectDir, project, appDir);
  const appConfig = {
    ...managedConfig,
    serviceId,
    staticPublishVersionSpec: packageSpec,
    packageLock: undefined,
    generatedFrom: {
      template: managedConfig.template.name,
      staticPublishVersion: version,
      generatedAt: new Date().toISOString().slice(0, 10),
    },
  };
  const files = generateApp(appConfig);

  // The publish settings: the same file as an ejected scaffold, if the section
  // is what scaffold --managed wrote; else the data of the section.
  if (!isScaffoldedPublishContent(project.publishContent, appConfig, projectDir)) {
    files['publish-content.config.js'] = renderPublishContentConfig(project.publishContent as Record<string, unknown>, projectDir, appDir, projectFile);
  }

  // The template's lockfile, without this package. npm install adds it.
  const lock = readTemplateLockfile(managedConfig.template.name);
  if (appConfig.name != null) {
    lock.name = appConfig.name;
    lock.packages[''] = { ...lock.packages[''], name: appConfig.name };
  }
  files['package-lock.json'] = JSON.stringify(lock, undefined, 2) + '\n';

  console.log(`📦 Writing the app into ${rootRelative(appDir)}...`);
  writeManagedAppFiles(appDir, files);

  // Pin this package: "^<version>" stays in the dependencies of package.json,
  // and the lockfile gets exactly <version>.
  const installArgs = testSpec != null ?
    [ 'install', '--no-audit', '--no-fund' ] :
    [ 'install', '--save-prod', `${THIS_PACKAGE}@${version}`, '--no-audit', '--no-fund' ];
  console.log(`npm ${installArgs.join(' ')}`);
  const install = child_process.spawnSync('npm', installArgs, { cwd: appDir, stdio: [ 'ignore', process.stderr, 'inherit' ] });
  if (install.error != null || install.status !== 0) {
    fail('failed', `npm install failed in ${rootRelative(appDir)}. ${projectFile} was not changed. Fix the problem, and run eject again with --force.`);
    return;
  }

  fs.rmSync(path.resolve(projectDir, projectFile));

  console.log(`
🎉 Ejected into ${rootRelative(appDir)}. You now own the app and its upgrades (see MIGRATING.md).

- ${projectFile} is deleted. ${rootRelative(appDir)}/${RC_FILE_NAME} and publish-content.config.js have its settings.
  Commit ${rootRelative(appDir)}.
- Run the commands of this CLI in ${rootRelative(appDir)} now.
- You can delete ${MANAGED_APP_DIR}/. The line '/.static-publish/' in .gitignore is not needed any more.
- The working directory stays where it was. Run 'publish-content --local' again before 'npm run dev:start',
  because the local KV Store has paths relative to the app.
`);
}
