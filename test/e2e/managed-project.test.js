/*
 * Copyright Fastly, Inc.
 * Licensed under the MIT license. See LICENSE file for details.
 */

// Scaffolds a managed project (static-publish.project.mjs, or .js in a package
// with "type": "module"), and runs the commands from the project dir. No network and no credentials are necessary.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';

import { makeTempDir, removeDir, runCli, writeFixtureContent } from './helpers.js';

describe('managed project', () => {
  let dir;
  let projectDir;
  let scaffoldOutput;

  before(() => {
    dir = makeTempDir('managed');
    projectDir = path.resolve(dir, 'site');
    writeFixtureContent(path.resolve(projectDir, 'public'));
    fs.writeFileSync(path.resolve(projectDir, '.gitignore'), 'node_modules\n');
    ({ output: scaffoldOutput } = runCli([ '--managed', '--root-dir', './public', '--kv-store-name', 'e2e-content' ], { cwd: projectDir }));
  });

  after(() => {
    if (dir != null) {
      removeDir(dir);
    }
  });

  test('scaffold --managed writes only the project file and .gitignore lines', () => {
    assert.deepEqual(fs.readdirSync(projectDir).sort(), [ '.gitignore', 'public', 'static-publish.project.mjs' ]);
    assert.equal(fs.readFileSync(path.resolve(projectDir, '.gitignore'), 'utf-8'),
      'node_modules\n\n# @fastly/compute-js-static-publish\n/.static-publish/\n/static-publisher/\n');
    assert.match(scaffoldOutput, /Added to \.gitignore: \/\.static-publish\/, \/static-publisher\//);
  });

  test('the project file has the sections', () => {
    const text = fs.readFileSync(path.resolve(projectDir, 'static-publish.project.mjs'), 'utf-8');
    assert.match(text, /staticPublisherWorkingDir: "\.\/static-publisher"/);
    assert.match(text, /publishContent: \{\n {4}rootDir: "\.\/public"/);
    assert.match(text, /^ {4}serviceId: undefined,$/m);
    assert.match(text, /staticPublishVersion: "\d+\.\d+\.\d+/);
  });

  test('publish-content runs from the project dir, with the working dir beside the project file', () => {
    runCli([ 'publish-content', '--local' ], { cwd: projectDir });
    const kvStoreJson = JSON.parse(fs.readFileSync(path.resolve(projectDir, 'static-publisher/kvstore.json'), 'utf-8'));
    assert.ok('default_index_live' in kvStoreJson, 'the live collection is published');
    assert.ok(!fs.existsSync(path.resolve(projectDir, '.static-publish')), 'publishing does not need a generated app');
  });

  test('the banner says that it is a managed project', () => {
    const { output } = runCli([ 'collections', 'list', '--local' ], { cwd: projectDir });
    assert.match(output, /Management mode, managed project/);
    assert.match(output, /live \*DEFAULT\*/);
  });

  test('--project-dir from another directory', () => {
    const { output } = runCli([ 'collections', 'list', '--local', '--project-dir', 'site' ], { cwd: dir });
    assert.match(output, /live \*DEFAULT\*/);
  });

  test('--config replaces publishContent for one run', () => {
    fs.mkdirSync(path.resolve(projectDir, 'other'));
    fs.writeFileSync(path.resolve(projectDir, 'other/only.html'), '<h1>Only</h1>');
    fs.writeFileSync(path.resolve(projectDir, 'other.config.js'), `export default { rootDir: './other' };\n`);
    runCli([ 'publish-content', '--local', '--config', './other.config.js', '--collection-name', 'other' ], { cwd: projectDir });
    const kvStoreJson = JSON.parse(fs.readFileSync(path.resolve(projectDir, 'static-publisher/kvstore.json'), 'utf-8'));
    assert.ok('default_index_other' in kvStoreJson, 'the other collection is published');
  });

  test('a project file and an rc in one directory is an error', () => {
    const conflictDir = makeTempDir('managed-conflict');
    try {
      fs.writeFileSync(path.resolve(conflictDir, 'static-publish.project.js'), 'export default {};');
      fs.writeFileSync(path.resolve(conflictDir, 'static-publish.rc.js'), 'export default {};');
      const result = runCli([ 'collections', 'list' ], { cwd: conflictDir, allowFailure: true });
      assert.notEqual(result.status, 0);
      assert.match(result.output, /both static-publish\.project\.js .* and static-publish\.rc\.js/);
    } finally {
      removeDir(conflictDir);
    }
  });

  test('a project file without publishContent is an error', () => {
    const badDir = makeTempDir('managed-bad');
    try {
      fs.writeFileSync(path.resolve(badDir, 'static-publish.project.js'),
        `export default { kvStoreName: 'x', publishId: 'default', defaultCollectionName: 'live', staticPublisherWorkingDir: './static-publisher' };`);
      const result = runCli([ 'publish-content', '--local' ], { cwd: badDir, allowFailure: true });
      assert.notEqual(result.status, 0);
      assert.match(result.output, /publishContent must be specified/);
    } finally {
      removeDir(badDir);
    }
  });

  test('a working dir that is the project dir is an error', () => {
    const badDir = makeTempDir('managed-working-dir');
    try {
      fs.writeFileSync(path.resolve(badDir, 'static-publish.project.js'),
        `export default { kvStoreName: 'x', publishId: 'default', defaultCollectionName: 'live', staticPublisherWorkingDir: './', publishContent: { rootDir: './public' } };`);
      const result = runCli([ 'collections', 'list', '--local' ], { cwd: badDir, allowFailure: true });
      assert.notEqual(result.status, 0);
      assert.match(result.output, /staticPublisherWorkingDir must be a relative path/);
    } finally {
      removeDir(badDir);
    }
  });

  test('in a package with "type": "module", scaffold --managed writes a .js project file that the commands load', () => {
    const esmDir = makeTempDir('managed-module');
    try {
      writeFixtureContent(path.resolve(esmDir, 'public'));
      fs.writeFileSync(path.resolve(esmDir, 'package.json'), JSON.stringify({ type: 'module' }));
      const { output } = runCli([ '--managed', '--root-dir', './public', '--kv-store-name', 'e2e-content' ], { cwd: esmDir });
      assert.match(output, /Managed project created: .*static-publish\.project\.js$/m);
      assert.ok(fs.existsSync(path.resolve(esmDir, 'static-publish.project.js')));
      assert.ok(!fs.existsSync(path.resolve(esmDir, 'static-publish.project.mjs')));
      runCli([ 'publish-content', '--local' ], { cwd: esmDir });
      const kvStoreJson = JSON.parse(fs.readFileSync(path.resolve(esmDir, 'static-publisher/kvstore.json'), 'utf-8'));
      assert.ok('default_index_live' in kvStoreJson, 'the live collection is published');
    } finally {
      removeDir(esmDir);
    }
  });

  test('in a commonjs package, scaffold --managed writes a .mjs project file that the commands load', () => {
    const cjsDir = makeTempDir('managed-commonjs');
    try {
      writeFixtureContent(path.resolve(cjsDir, 'public'));
      fs.writeFileSync(path.resolve(cjsDir, 'package.json'), JSON.stringify({ type: 'commonjs' }));
      const { output } = runCli([ '--managed', '--root-dir', './public', '--kv-store-name', 'e2e-content' ], { cwd: cjsDir });
      assert.match(output, /Managed project created: .*static-publish\.project\.mjs/);
      assert.ok(fs.existsSync(path.resolve(cjsDir, 'static-publish.project.mjs')));
      assert.ok(!fs.existsSync(path.resolve(cjsDir, 'static-publish.project.js')));
      runCli([ 'publish-content', '--local' ], { cwd: cjsDir });
      const kvStoreJson = JSON.parse(fs.readFileSync(path.resolve(cjsDir, 'static-publisher/kvstore.json'), 'utf-8'));
      assert.ok('default_index_live' in kvStoreJson, 'the live collection is published');

      // A second project file in the directory is an error.
      fs.writeFileSync(path.resolve(cjsDir, 'static-publish.project.cjs'), 'module.exports = {};');
      const result = runCli([ 'collections', 'list', '--local' ], { cwd: cjsDir, allowFailure: true });
      assert.notEqual(result.status, 0);
      assert.match(result.output, /more than one project file: static-publish\.project\.mjs, static-publish\.project\.cjs/);
    } finally {
      removeDir(cjsDir);
    }
  });
});
