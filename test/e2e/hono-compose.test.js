/*
 * Copyright Fastly, Inc.
 * Licensed under the MIT license. See LICENSE file for details.
 */

// Plugin modules: scaffolds hono apps (ejected and managed), adds
// plugins to hono-compose/, builds them (the prebuild hook bundles the
// plugins), and
// serves the app with `fastly compute serve` or `dev`. Also template init, the
// fingerprint, eject, and the hint. Needs the Fastly CLI and network access for
// `npm install`. No credentials are necessary.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';

import {
  CLI_PATH,
  REPO_DIR,
  makeTempDir,
  rawRequest,
  removeDir,
  run,
  runCli,
  scaffoldApp,
  skipUnlessFastlyCli,
  startServe,
  writeFixtureContent,
} from './helpers.js';

const HTML = { accept: 'text/html' };
const NO_TOKEN = { FASTLY_API_TOKEN: '', FASTLY_SERVICE_ID: '' };

const startDev = (projectDir, serveArgs = []) => startServe(projectDir, {
  command: (addr) => [ process.execPath, [ CLI_PATH, 'dev', '--', '--addr', addr, ...serveArgs ] ],
});

// Requests the URL until check(res) is true, or fails after the timeout. A
// restart of the app can take some time.
async function waitForResponse(url, check, message) {
  const end = Date.now() + 120_000;
  for (;;) {
    const res = await rawRequest(url).catch(() => null);
    if (res != null && check(res)) {
      return res;
    }
    if (Date.now() > end) {
      assert.fail(message);
    }
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
}

function writeFiles(dir, files) {
  for (const [ file, content ] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.resolve(dir, file)), { recursive: true });
    fs.writeFileSync(path.resolve(dir, file), content);
  }
}

// Modules that use options, a binding, a helper in lib/, and each phase.
// 05-early.ts sorts before 10-header.ts, but its routes phase runs after
// the middleware phase of 10-header.ts.
const MODULES = {
  '10-header.ts': `\
import { definePlugin } from '@fastly/compute-js-static-publish/hono';
import { createMiddleware } from 'hono/factory';
import { headerName } from './lib/names';

export default definePlugin({ bindings: { site: 'ConfigStore:site_config' } }, (app, options?: { value?: string }) => {
  app.use('*', createMiddleware(async (c, next) => {
    await next();
    c.header(headerName, options?.value ?? 'no-options');
  }));
});
`,
  '05-early.ts': `\
import { definePlugin } from '@fastly/compute-js-static-publish/hono';

export default definePlugin({
  routes: (app) => {
    app.get('/early', (c) => c.text('from a routes route'));
  },
});
`,
  'hello.ts': `\
import { definePlugin } from '@fastly/compute-js-static-publish/hono';

export default definePlugin({
  routes: (app) => {
    app.get('/hello', (c) => c.json({ hello: 'from a plugin route' }));
  },
});
`,
  '20-docs.ts': `\
import { definePlugin } from '@fastly/compute-js-static-publish/hono';

export default definePlugin((app, options?: { path?: string }) => {
  app.use(options?.path ?? '/no-options/*', async (c, next) => {
    await next();
    c.header('x-docs', 'yes');
  });
});
`,
  'after.ts': `\
import { definePlugin } from '@fastly/compute-js-static-publish/hono';

export default definePlugin({
  afterFilesRoutes: (app) => {
    app.on([ 'GET', 'POST' ], '/about.html', (c) => c.text('from a route after the files'));
    app.get('/after-files', (c) => c.text('from a route after the files'));
  },
});
`,
  'lib/names.ts': `export const headerName = 'x-plugin';\n`,
};

// Adds templateOptions.hono to the top level of a config file.
function addTemplateOptions(file, hono) {
  const text = fs.readFileSync(file, 'utf-8');
  const marker = '  publishId: ';
  assert.ok(text.includes(marker));
  fs.writeFileSync(file, text.replace(marker, `  templateOptions: { hono: ${JSON.stringify(hono)} },\n${marker}`));
}

describe('plugin modules in an ejected app', { skip: skipUnlessFastlyCli() }, () => {
  let dir;
  let computeJsDir;
  let composeDir;
  let server;

  before(async () => {
    dir = makeTempDir('hono-ext');
    writeFixtureContent(path.resolve(dir, 'public'));
    computeJsDir = scaffoldApp(dir, [ '--kv-store-name', 'e2e-content', '--template', 'hono' ]);
    composeDir = path.resolve(dir, 'hono-compose');
    writeFiles(composeDir, MODULES);
    addTemplateOptions(path.resolve(computeJsDir, 'static-publish.rc.js'), { compose: { plugins: { header: { value: 'from-options' }, docs: { path: '/docs/*' } } } });
    runCli([ 'publish-content', '--local' ], { cwd: computeJsDir });
    server = await startServe(computeJsDir);
  });

  after(async () => {
    await server?.stop();
    if (dir != null) {
      removeDir(dir);
    }
  });

  test('scaffold makes the folder of the plugins next to the app', () => {
    for (const file of [ 'package.json', 'tsconfig.json', '.gitignore', '_example.ts' ]) {
      assert.ok(fs.existsSync(path.resolve(composeDir, file)), file);
    }
    assert.match(fs.readFileSync(path.resolve(computeJsDir, 'static-publish.rc.js'), 'utf-8'), /composeDir: "\.\.\/hono-compose"/);
    const packageJson = JSON.parse(fs.readFileSync(path.resolve(composeDir, 'package.json'), 'utf-8'));
    assert.ok(packageJson.peerDependencies.hono);
    assert.ok(packageJson.peerDependencies['@fastly/compute-js-static-publish']);
  });

  test('the middleware runs, with its options', async () => {
    const res = await rawRequest(server.baseUrl + '/', { headers: HTML });
    assert.equal(res.status, 200);
    assert.match(res.body.toString(), /<h1>Home<\/h1>/);
    assert.equal(res.headers['x-plugin'], 'from-options');
  });

  test('the route comes before the published files', async () => {
    const res = await rawRequest(server.baseUrl + '/hello');
    assert.equal(res.status, 200);
    assert.deepEqual(JSON.parse(res.body.toString()), { hello: 'from a plugin route' });
  });

  test('the middleware phase of all modules comes before their routes phase', async () => {
    const res = await rawRequest(server.baseUrl + '/early');
    assert.equal(res.status, 200);
    assert.equal(res.body.toString(), 'from a routes route');
    assert.equal(res.headers['x-plugin'], 'from-options', 'the middleware of 10-header.ts runs for the route of 05-early.ts');
  });

  test('a middleware runs only on its path, from its options', async () => {
    const docs = await rawRequest(server.baseUrl + '/docs/', { headers: HTML });
    assert.equal(docs.status, 200);
    assert.equal(docs.headers['x-docs'], 'yes');
    const home = await rawRequest(server.baseUrl + '/', { headers: HTML });
    assert.equal(home.status, 200);
    assert.equal(home.headers['x-docs'], undefined);
  });

  test('the afterFilesRoutes phase gets only the requests that no published file matches', async () => {
    const file = await rawRequest(server.baseUrl + '/about.html');
    assert.equal(file.status, 200);
    assert.match(file.body.toString(), /<h1>About<\/h1>/);
    const post = await rawRequest(server.baseUrl + '/about.html', { method: 'POST' });
    assert.equal(post.status, 200);
    assert.equal(post.body.toString(), 'from a route after the files');
    const noFile = await rawRequest(server.baseUrl + '/after-files');
    assert.equal(noFile.status, 200);
    assert.equal(noFile.body.toString(), 'from a route after the files');
  });

  test('the bundle leaves hono as an import', () => {
    const bundle = fs.readFileSync(path.resolve(computeJsDir, 'src/hono-compose.generated.js'), 'utf-8');
    assert.match(bundle, /from "hono\/factory"/);
    assert.match(bundle, /x-plugin/, 'the helper in lib/ is bundled');
  });

  test('template init --check: up to date, and then out of date', () => {
    assert.equal(runCli([ 'template', 'init', '--check' ], { cwd: computeJsDir }).status, 0);
    const packageJsonPath = path.resolve(composeDir, 'package.json');
    const original = fs.readFileSync(packageJsonPath, 'utf-8');
    try {
      const packageJson = JSON.parse(original);
      packageJson.peerDependencies.hono = '^4.0.0';
      fs.writeFileSync(packageJsonPath, JSON.stringify(packageJson));
      const result = runCli([ 'template', 'init', '--check' ], { cwd: computeJsDir, allowFailure: true });
      assert.equal(result.status, 2, result.output);
      assert.match(result.output, /is out of date/);
      assert.match(result.output, /peerDependencies\.hono is \^4\.0\.0/);
      assert.equal(runCli([ 'template', 'init' ], { cwd: computeJsDir }).status, 0);
      assert.equal(runCli([ 'template', 'init', '--check' ], { cwd: computeJsDir }).status, 0);
    } finally {
      fs.writeFileSync(packageJsonPath, original);
    }
  });

  test('a binding with two resources stops the build, and names both sources', () => {
    const rcPath = path.resolve(computeJsDir, 'static-publish.rc.js');
    const original = fs.readFileSync(rcPath, 'utf-8');
    try {
      fs.writeFileSync(rcPath, original.replace('templateOptions: { hono: {', `templateOptions: { hono: {"bindings":{"site":"ConfigStore:other"},`));
      const result = run('npm', [ 'run', 'build' ], { cwd: computeJsDir, allowFailure: true });
      assert.notEqual(result.status, 0);
      assert.match(result.output, /The binding 'site' is 'ConfigStore:other' in templateOptions\.hono\.bindings, but 'ConfigStore:site_config' in hono-compose\/10-header\.ts/);
    } finally {
      fs.writeFileSync(rcPath, original);
    }
  });
});

describe('plugin modules in a managed project', { skip: skipUnlessFastlyCli() }, () => {
  let dir;
  let projectDir;
  let server;
  const fingerprint = () => JSON.parse(runCli([ 'status', '--json' ], { cwd: projectDir, env: NO_TOKEN }).stdout).fingerprint.current;

  before(async () => {
    dir = makeTempDir('hono-ext-managed');
    projectDir = path.resolve(dir, 'site');
    writeFixtureContent(path.resolve(projectDir, 'public'));
    runCli([ '--managed', '--template', 'hono', '--root-dir', './public', '--kv-store-name', 'e2e-content' ], { cwd: projectDir });
    writeFiles(path.resolve(projectDir, 'hono-compose'), MODULES);
    runCli([ 'publish-content', '--local' ], { cwd: projectDir });
    server = await startDev(projectDir);
  });

  after(async () => {
    await server?.stop();
    if (dir != null) {
      removeDir(dir);
    }
  });

  test('scaffold --managed makes the folder of the plugins next to the project file', () => {
    assert.ok(fs.existsSync(path.resolve(projectDir, 'hono-compose/package.json')));
    const rc = fs.readFileSync(path.resolve(projectDir, '.static-publish/app/static-publish.rc.js'), 'utf-8');
    assert.match(rc, /composeDir: "\.\.\/\.\.\/hono-compose"/);
  });

  test('dev serves the plugins', async () => {
    const res = await rawRequest(server.baseUrl + '/hello');
    assert.deepEqual(JSON.parse(res.body.toString()), { hello: 'from a plugin route' });
    const home = await rawRequest(server.baseUrl + '/', { headers: HTML });
    assert.equal(home.headers['x-plugin'], 'no-options');
  });

  test('a change to a module changes the fingerprint', () => {
    const before = fingerprint();
    const file = path.resolve(projectDir, 'hono-compose/lib/names.ts');
    const original = fs.readFileSync(file, 'utf-8');
    try {
      fs.writeFileSync(file, original.replace('x-plugin', 'x-plugin-2'));
      assert.notEqual(fingerprint(), before);
    } finally {
      fs.writeFileSync(file, original);
    }
    assert.equal(fingerprint(), before);
  });

  test('status lists the template and the packages that it provides', () => {
    const json = JSON.parse(runCli([ 'status', '--json' ], { cwd: projectDir, env: NO_TOKEN }).stdout);
    assert.equal(json.template.name, 'hono');
    assert.ok(json.template.provides.hono);
    assert.ok(json.template.provides['@fastly/compute-js-static-publish']);
  });

  test('eject writes the path of the folder of the plugins relative to the new rc, and the app builds', () => {
    const ejectDir = makeTempDir('hono-ext-eject');
    try {
      fs.cpSync(projectDir, ejectDir, { recursive: true, filter: (src) => !src.includes(`${path.sep}.static-publish`) });
      const result = runCli([ 'eject' ], { cwd: ejectDir, env: { CJSP_TEST_ONLY_EJECT_PACKAGE_SPEC: `file:${REPO_DIR}`, FASTLY_SERVICE_ID: '' } });
      assert.equal(result.status, 0, result.output);
      const appDir = path.resolve(ejectDir, 'compute-js');
      assert.match(fs.readFileSync(path.resolve(appDir, 'static-publish.rc.js'), 'utf-8'), /composeDir: "\.\.\/hono-compose"/);
      run('npm', [ 'run', 'build' ], { cwd: appDir });
      assert.match(fs.readFileSync(path.resolve(appDir, 'src/hono-compose.generated.js'), 'utf-8'), /from a plugin route/);
    } finally {
      removeDir(ejectDir);
    }
  });
});

describe('the helpers of the app in a plugin', { skip: skipUnlessFastlyCli() }, () => {
  // The use case: serve /theme/* on a preview, from the selected collection, or
  // from the default collection if the preview is missing, with a plain 404
  // (never the 404 page of the collection).
  const THEME_MODULE = `\
import { definePlugin } from '@fastly/compute-js-static-publish/hono';

export default definePlugin((app, options, { staticResponse }) => {
  app.use('/theme/*', async (c, next) => {
    if (c.var.staticPublisher.collectionName == null) {
      return next();
    }
    return await staticResponse(c, { onMissing: 'default' }) ?? c.text('No theme file', 404);
  });
});
`;
  // The same use case with serveStatic() and except() of hono/combine.
  const BRAND_MODULE = `\
import { definePlugin } from '@fastly/compute-js-static-publish/hono';
import { except } from 'hono/combine';

export default definePlugin((app, options, { serveStatic }) => {
  const notPreview = (c) => c.var.staticPublisher.collectionName == null;
  app.use('/brand/*', except(notPreview,
    serveStatic({ onMissing: 'default' }),
    (c) => c.text('No brand file', 404),
  ));
});
`;
  // A page for a missing preview, with a 404, and the 404 page with a 410.
  const NOTICE_MODULE = `\
import { definePlugin } from '@fastly/compute-js-static-publish/hono';

export default definePlugin((app, options, { isCollectionAvailable, staticResponse, fallbackResponse }) => {
  app.use('/notice/*', async (c, next) => {
    if (await isCollectionAvailable(c)) {
      return next();
    }
    return await staticResponse(c, { path: '/about.html', collectionName: null, status: 404 }) ?? c.text('No page', 500);
  });
  app.get('/gone', async (c) => await fallbackResponse(c, { status: 410 }) ?? c.text('No fallback', 500));
});
`;
  const PREVIEW = 'x-preview';
  let dir;
  let projectDir;
  let server;

  before(async () => {
    dir = makeTempDir('hono-ext-helpers');
    projectDir = path.resolve(dir, 'site');
    const publicDir = path.resolve(projectDir, 'public');
    writeFixtureContent(publicDir);
    fs.mkdirSync(path.resolve(publicDir, 'theme'), { recursive: true });
    fs.mkdirSync(path.resolve(publicDir, 'brand'), { recursive: true });
    runCli([ '--managed', '--template', 'hono', '--root-dir', './public', '--kv-store-name', 'e2e-content', '--collection-selection', `header:${PREVIEW}` ], { cwd: projectDir });
    writeFiles(path.resolve(projectDir, 'hono-compose'), { '10-theme.ts': THEME_MODULE, '20-brand.ts': BRAND_MODULE, '30-notice.ts': NOTICE_MODULE });
    fs.writeFileSync(path.resolve(publicDir, 'theme/site.css'), '/* live */');
    fs.writeFileSync(path.resolve(publicDir, 'brand/logo.css'), '/* live */');
    runCli([ 'publish-content', '--local' ], { cwd: projectDir });
    fs.writeFileSync(path.resolve(publicDir, 'theme/site.css'), '/* pr-1 */');
    fs.writeFileSync(path.resolve(publicDir, 'brand/logo.css'), '/* pr-1 */');
    runCli([ 'publish-content', '--local', '--collection-name', 'pr-1' ], { cwd: projectDir });
    server = await startDev(projectDir);
  });

  after(async () => {
    await server?.stop();
    if (dir != null) {
      removeDir(dir);
    }
  });

  const get = (pathname, preview) => rawRequest(server.baseUrl + pathname, { headers: { ...HTML, ...(preview != null ? { [PREVIEW]: preview } : {}) } });

  test('without a preview, the published files of the app serve it', async () => {
    const res = await get('/theme/site.css');
    assert.equal(res.status, 200);
    assert.equal(res.body.toString(), '/* live */');
  });

  test('a preview gets the file of the selected collection', async () => {
    const res = await get('/theme/site.css', 'pr-1');
    assert.equal(res.status, 200);
    assert.equal(res.body.toString(), '/* pr-1 */');
  });

  test("a missing preview gets the file of the default collection, with the default collection's headers", async () => {
    const res = await get('/theme/site.css', 'pr-9');
    assert.equal(res.status, 200);
    assert.equal(res.body.toString(), '/* live */');
    assert.equal(res.headers['x-robots-tag'], undefined);
  });

  test('no file: the plain 404 of the module, never the 404 page', async () => {
    const res = await get('/theme/missing.css', 'pr-1');
    assert.equal(res.status, 404);
    assert.equal(res.body.toString(), 'No theme file');
  });

  test('the same with serveStatic() and except(): each case', async () => {
    assert.equal((await get('/brand/logo.css')).body.toString(), '/* live */');
    assert.equal((await get('/brand/logo.css', 'pr-1')).body.toString(), '/* pr-1 */');
    const missingPreview = await get('/brand/logo.css', 'pr-9');
    assert.equal(missingPreview.status, 200);
    assert.equal(missingPreview.body.toString(), '/* live */');
    assert.equal(missingPreview.headers['x-robots-tag'], undefined);
    const noFile = await get('/brand/missing.css', 'pr-1');
    assert.equal(noFile.status, 404);
    assert.equal(noFile.body.toString(), 'No brand file');
  });

  test('without a preview, a missing file goes on to the app (except() skips the module)', async () => {
    const res = await get('/brand/missing.css');
    assert.equal(res.status, 404);
    assert.notEqual(res.body.toString(), 'No brand file');
  });

  test('isCollectionAvailable() and staticResponse() with a status: a page for a missing preview', async () => {
    const missing = await get('/notice/x', 'pr-9');
    assert.equal(missing.status, 404);
    assert.match(missing.body.toString(), /<h1>About<\/h1>/);
    const available = await get('/notice/x', 'pr-1');
    assert.equal(available.status, 404);
    assert.doesNotMatch(available.body.toString(), /<h1>About<\/h1>/);
  });

  test('fallbackResponse() with a status: the 404 page with a 410', async () => {
    const res = await get('/gone');
    assert.equal(res.status, 410);
    assert.match(res.body.toString(), /<h1>Not found<\/h1>/);
  });

  test('outside the module, a missing preview still gets the 404 of collectionSelection', async () => {
    const res = await get('/about.html', 'pr-9');
    assert.equal(res.status, 404);
    assert.doesNotMatch(res.body.toString(), /<h1>About<\/h1>/);
  });
});

describe('npm run dev:watch in an ejected hono app', { skip: skipUnlessFastlyCli() }, () => {
  let dir;
  let composeDir;
  let server;

  before(async () => {
    dir = makeTempDir('hono-ext-dev-watch');
    writeFixtureContent(path.resolve(dir, 'public'));
    const computeJsDir = scaffoldApp(dir, [ '--kv-store-name', 'e2e-content', '--template', 'hono' ]);
    composeDir = path.resolve(dir, 'hono-compose');
    writeFiles(composeDir, MODULES);
    runCli([ 'publish-content', '--local' ], { cwd: computeJsDir });
    server = await startServe(computeJsDir, {
      command: (addr) => [ 'npm', [ 'run', 'dev:watch', '--', '--addr', addr ] ],
    });
  });

  after(async () => {
    await server?.stop();
    if (dir != null) {
      removeDir(dir);
    }
  });

  test('a change to a module restarts the app', async () => {
    await waitForResponse(server.baseUrl + '/hello', res => /from a plugin route/.test(res.body.toString()), 'the route');
    const file = path.resolve(composeDir, 'hello.ts');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf-8').replace('from a plugin route', 'changed while dev:watch runs'));
    await waitForResponse(server.baseUrl + '/hello', res => /changed while dev:watch runs/.test(res.body.toString()), 'the changed route');
  });
});

describe('dev --watch in a managed hono project that starts without the folder of the plugins', { skip: skipUnlessFastlyCli() }, () => {
  let dir;
  let server;

  before(async () => {
    dir = makeTempDir('hono-ext-watch');
    writeFixtureContent(path.resolve(dir, 'public'));
    runCli([ '--managed', '--template', 'hono', '--root-dir', './public', '--kv-store-name', 'e2e-content' ], { cwd: dir });
    fs.rmSync(path.resolve(dir, 'hono-compose'), { recursive: true });
    runCli([ 'publish-content', '--local' ], { cwd: dir });
    server = await startDev(dir, [ '--watch' ]);
  });

  after(async () => {
    await server?.stop();
    if (dir != null) {
      removeDir(dir);
    }
  });

  test('the app runs without the folder', async () => {
    const res = await rawRequest(server.baseUrl + '/', { headers: HTML });
    assert.equal(res.status, 200);
    assert.equal(res.headers['x-plugin'], undefined);
  });

  test('a new folder, and then a change to a module, restart the app', async () => {
    writeFiles(path.resolve(dir, 'hono-compose'), MODULES);
    await waitForResponse(server.baseUrl + '/hello', res => res.status === 200 && /from a plugin route/.test(res.body.toString()), 'the route of the new folder');
    const file = path.resolve(dir, 'hono-compose/hello.ts');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf-8').replace('from a plugin route', 'changed while dev runs'));
    await waitForResponse(server.baseUrl + '/hello', res => /changed while dev runs/.test(res.body.toString()), 'the changed route');
  });
});

describe('the hint when a managed hono project has no folder of the plugins', () => {
  let dir;

  before(() => {
    dir = makeTempDir('hono-ext-hint');
    writeFixtureContent(path.resolve(dir, 'public'));
    runCli([ '--managed', '--template', 'hono', '--root-dir', './public', '--kv-store-name', 'e2e-content' ], { cwd: dir });
    fs.rmSync(path.resolve(dir, 'hono-compose'), { recursive: true });
  });

  after(() => {
    if (dir != null) {
      removeDir(dir);
    }
  });

  test('deploy shows the hint', () => {
    const result = runCli([ 'deploy' ], { cwd: dir, env: NO_TOKEN, allowFailure: true });
    assert.match(result.output, /No \.\/hono-compose folder\. To add your own Hono middleware and routes with plugins, run: npx @fastly\/compute-js-static-publish(@[a-z-]+)? template init/);
  });
});

describe('the names of earlier betas of 8.1 in a managed hono project', () => {
  let dir;

  before(() => {
    dir = makeTempDir('hono-old-names');
    writeFixtureContent(path.resolve(dir, 'public'));
    runCli([ '--managed', '--template', 'hono', '--root-dir', './public', '--kv-store-name', 'e2e-content' ], { cwd: dir });
  });

  after(() => {
    if (dir != null) {
      removeDir(dir);
    }
  });

  test('template init does not make hono-compose/ when hono-extensions/ has files', () => {
    fs.renameSync(path.resolve(dir, 'hono-compose'), path.resolve(dir, 'hono-extensions'));
    fs.writeFileSync(path.resolve(dir, 'hono-extensions/auth.ts'), 'export default {};\n');
    try {
      const result = runCli([ 'template', 'init' ], { cwd: dir, allowFailure: true });
      assert.notEqual(result.status, 0);
      assert.match(result.output, /The folder hono-extensions\/ is now hono-compose\/\. Rename it/);
      assert.ok(!fs.existsSync(path.resolve(dir, 'hono-compose')));
    } finally {
      fs.renameSync(path.resolve(dir, 'hono-extensions'), path.resolve(dir, 'hono-compose'));
      fs.rmSync(path.resolve(dir, 'hono-compose/auth.ts'));
    }
  });

  test('an old key in the project file is an error that gives the new name', () => {
    const projectFile = path.resolve(dir, 'static-publish.project.mjs');
    const original = fs.readFileSync(projectFile, 'utf-8');
    assert.ok(original.includes('  publishId: '));
    fs.writeFileSync(projectFile, original.replace('  publishId: ', '  templateOptions: { hono: { extensions: {} } },\n  publishId: '));
    try {
      const result = runCli([ 'template', 'init', '--check' ], { cwd: dir, allowFailure: true });
      assert.notEqual(result.status, 0);
      assert.match(result.output, /templateOptions\.hono\.extensions is now templateOptions\.hono\.compose\.plugins\./);
    } finally {
      fs.writeFileSync(projectFile, original);
    }
  });
});
