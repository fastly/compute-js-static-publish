/*
 * Copyright Fastly, Inc.
 * Licensed under the MIT license. See LICENSE file for details.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';

import {
  ProjectFileConflictError,
  findProjectFile,
  findProjectFileNames,
  newProjectFileName,
  projectFileName,
} from '../../build/cli/cli/util/project-file-lookup.js';
import { detectProjectMode, loadProjectFile } from '../../build/cli/cli/util/config.js';
import { loadAppTemplate } from '../../build/cli/cli/commands/scaffold/app-template.js';
import { renderProjectFile } from '../../build/cli/cli/managed/project-file.js';
import { writeBackServiceId, writeBackStaticPublishVersion } from '../../build/cli/cli/managed/project-edit.js';

const tempDirs = [];
function makeTempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cjsp-unit-lookup-'));
  tempDirs.push(dir);
  return dir;
}
after(() => {
  for (const dir of tempDirs) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('project file lookup', () => {
  test('no project file', () => {
    const dir = makeTempDir();
    assert.deepEqual(findProjectFileNames(dir), []);
    assert.equal(findProjectFile(dir), null);
    assert.equal(projectFileName(dir), 'static-publish.project.js');
  });

  for (const name of [ 'static-publish.project.js', 'static-publish.project.mjs', 'static-publish.project.cjs' ]) {
    test(`one file: ${name}`, () => {
      const dir = makeTempDir();
      fs.writeFileSync(path.join(dir, name), '');
      assert.deepEqual(findProjectFileNames(dir), [ name ]);
      assert.equal(findProjectFile(dir), name);
      assert.equal(projectFileName(dir), name);
      assert.equal(detectProjectMode(dir), 'managed');
    });
  }

  test('two files: an error that names them', () => {
    const dir = makeTempDir();
    fs.writeFileSync(path.join(dir, 'static-publish.project.js'), '');
    fs.writeFileSync(path.join(dir, 'static-publish.project.cjs'), '');
    assert.throws(() => findProjectFile(dir), (err) => {
      assert.ok(err instanceof ProjectFileConflictError);
      assert.match(err.message, /static-publish\.project\.js, static-publish\.project\.cjs/);
      return true;
    });
    assert.equal(projectFileName(dir), 'static-publish.project.js');
    assert.equal(detectProjectMode(dir), 'conflict');
  });
});

describe('newProjectFileName', () => {
  function dirWithType(type) {
    const dir = makeTempDir();
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(type === undefined ? {} : { type }));
    return dir;
  }

  test('type commonjs: .mjs', () => {
    assert.equal(newProjectFileName(dirWithType('commonjs')), 'static-publish.project.mjs');
  });
  test('type module, or no type: .js', () => {
    assert.equal(newProjectFileName(dirWithType('module')), 'static-publish.project.js');
    assert.equal(newProjectFileName(dirWithType(undefined)), 'static-publish.project.js');
  });
  test('the nearest package.json counts, also above the dir', () => {
    const root = dirWithType('commonjs');
    const sub = path.join(root, 'sites', 'a');
    fs.mkdirSync(sub, { recursive: true });
    assert.equal(newProjectFileName(sub), 'static-publish.project.mjs');
    fs.writeFileSync(path.join(root, 'sites', 'package.json'), JSON.stringify({ type: 'module' }));
    assert.equal(newProjectFileName(sub), 'static-publish.project.js');
  });
  test('a package.json that cannot be parsed: .js', () => {
    const dir = makeTempDir();
    fs.writeFileSync(path.join(dir, 'package.json'), '{');
    assert.equal(newProjectFileName(dir), 'static-publish.project.js');
  });
});

describe('write-back on .mjs and .cjs text', () => {
  const mjs = [
    'export default {',
    '  storageMode: "kv-store",',
    '  managed: {',
    '    staticPublishVersion: "8.1.0",',
    '    serviceId: undefined,',
    '  },',
    '};',
    '',
  ].join('\n');
  const cjs = mjs.replace('export default', 'module.exports =');

  for (const [ label, text ] of [ [ '.mjs', mjs ], [ '.cjs', cjs ] ]) {
    test(`${label}: service ID and version`, () => {
      const withId = writeBackServiceId(text, 'SVC1');
      assert.match(withId, /^ {4}serviceId: "SVC1",$/m);
      const withVersion = writeBackStaticPublishVersion(withId, '8.2.0');
      assert.match(withVersion, /^ {4}staticPublishVersion: "8\.2\.0",$/m);
      assert.ok(withVersion.startsWith(label === '.mjs' ? 'export default {' : 'module.exports = {'));
    });
  }
});

describe('loading a project file', () => {
  const savedCwd = process.cwd();
  const settings = `{
  storageMode: 'kv-store',
  kvStore: { kvStoreName: 'my-store' },
  publishId: 'default',
  defaultCollectionName: 'live',
  staticPublisherWorkingDir: './static-publisher',
  publishContent: { rootDir: './public' },
  managed: { staticPublishVersion: '8.1.0' },
}`;

  async function load(name, text, packageJson) {
    const dir = makeTempDir();
    fs.writeFileSync(path.join(dir, name), text);
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(packageJson));
    process.chdir(dir);
    try {
      return await loadProjectFile();
    } finally {
      process.chdir(savedCwd);
    }
  }

  test('.cjs with module.exports, in a commonjs package', async () => {
    const project = await load('static-publish.project.cjs', `module.exports = ${settings};\n`, { type: 'commonjs' });
    assert.equal(project.rc.storageMode, 'kv-store');
    assert.equal(project.rc.publishId, 'default');
    assert.equal(project.managed.staticPublishVersion, '8.1.0');
  });

  test('.mjs with export default, in a commonjs package', async () => {
    const project = await load('static-publish.project.mjs', `export default ${settings};\n`, { type: 'commonjs' });
    assert.equal(project.rc.storageMode, 'kv-store');
    assert.equal(project.rc.publishId, 'default');
  });

  test('the rendered project file loads as .mjs', async () => {
    const text = renderProjectFile({
      name: 'x',
      description: 'x',
      storage: { mode: 'kv-store', kvStoreName: 'my-store' },
      publishId: 'default',
      defaultCollectionName: 'live',
      staticPublisherWorkingDir: '/x/static-publisher',
      rootDir: '/x/public',
      publicDir: '/x/public',
      staticDirs: [],
      notFoundPageFilename: '/x/public/404.html',
      autoIndex: [ 'index.html' ],
      autoExt: [ '.html' ],
      template: loadAppTemplate('plain'),
    }, '/x', '8.1.0');
    const project = await load('static-publish.project.mjs', text, { type: 'commonjs' });
    assert.equal(project.rc.storageMode, 'kv-store');
    assert.equal(project.rc.publishId, 'default');
  });
});
