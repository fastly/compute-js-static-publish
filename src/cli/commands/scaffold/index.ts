/*
 * Copyright Fastly, Inc.
 * Licensed under the MIT license. See LICENSE file for details.
 */

// This program creates a Fastly Compute JavaScript application
// in a subfolder named compute-js.
// This project can be served using fastly compute serve
// or deployed to a Compute service using fastly compute publish.

import * as child_process from 'node:child_process';
import * as path from 'node:path';
import * as fs from 'node:fs';

import { type CommandLineOptions, type OptionDefinition } from 'command-line-args';

import { parseCommandLine } from '../../util/args.js';
import { fail, recordFailure } from '../../util/output.js';
import { rootRelative } from '../../util/files.js';
import { cliCommand, findComputeJsStaticPublisherVersion, getOwnVersion, type PackageJson } from '../../util/package.js';
import { runTemplateInit } from '../manage/template/init.js';
import { templateHasInit } from '../../managed/template-init.js';
import { findHostnameForAwsS3RegionAndBucket } from '../../util/s3.js';
import {
  APP_TEMPLATE_NAMES,
  DEFAULT_APP_TEMPLATE_NAME,
  isAppTemplateName,
  loadAppTemplate,
} from './app-template.js';
import { COLLECTION_SELECTION_FLAGS_HELP, collectionSelectionFromFlags } from '../../util/collection-selection-flags.js';
import { type AppConfig, DEFAULT_APP_INFO, generateApp } from './generate-app.js';
import { renderProjectFile } from '../../managed/project-file.js';
import { dotRelative } from '../../util/files.js';
import { checkStaticPublisherWorkingDir } from '../../../models/config/static-publish-rc.js';
import { MANAGED_APP_DIR } from '../../../models/config/static-publish-project.js';
import { newProjectFileName } from '../../util/project-file-lookup.js';
import { COLLECTION_NAME_RULE, isValidCollectionName } from '../../../models/collections/index.js';

function help() {
  console.log(`\

Usage:
  ${cliCommand({ latest: true })} [options]

Description:
  Scaffold a new Compute app configured for static publishing.

  Note: If run inside a scaffolded project, this tool will automatically enter project
  management mode.

Options:
  --storage-mode <mode>                 Storage mode for content storage. 
                                        Can be "kv-store" or "s3".
                                        (default: kv-store)
  If --storage-mode=kv-store, then:
    --kv-store-name <name>              (required) Name of the KV Store.

  If --storage-mode=s3, then:
    --s3-region <region name>           (required) Region of the S3-compatible bucket.
    --s3-bucket <name>                  (required) Name of the S3-compatible bucket.
    --s3-endpoint <endpoint>            (optional) Custom endpoint of the S3-compatible bucket, if necessary.

  --root-dir <path>                     (required) Path to static content (e.g., ./public)
  -o, --output <dir>                    Output directory for Compute app (default: ./compute-js)
  --static-publisher-working-dir <dir>  Working directory for build artifacts (default: <output>/static-publisher)
                                        (default: ./compute-js/static-publisher)
  --publish-id <id>                     Advanced. Prefix for KV keys (default: "default")
  --default-collection-name <name>      Collection to serve when none is selected (default: "live")
  --template <name>                     The template of the app's code (default: "plain")
                                        Valid templates: ${APP_TEMPLATE_NAMES.join(', ')}

  --managed                             Write only the project file (a managed project) in the
                                        current directory, and add .static-publish/ and the working
                                        directory to .gitignore. The project file is
                                        static-publish.project.js if the nearest package.json has
                                        "type": "module", else static-publish.project.mjs.
                                        The CLI generates the app when it needs it.

Compute Service Metadata:
  --name <name>                         App name (for fastly.toml)
  --description <text>                  App description (for fastly.toml)
  --author <name/email>                 App author (for fastly.toml)
  --service-id <id>                     (optional) Fastly service ID

Server Config:
  --public-dir <path>                   Deprecated. Base dir for content (default: root-dir)
  --static-dir <path>,<path...>         Directory served with long TTL (can repeat)
  --spa <file>                          SPA fallback file, under --root-dir (e.g., ./public/index.html)
  --not-found-page <file>               404 fallback file, under --root-dir (e.g., ./public/404.html)
                                        (default: 404.html in --root-dir, if the file exists)
  --auto-index <name>,<name...>         Index filename (e.g., index.html,index.htm)
  --auto-ext <ext>,<ext...>             Automatic extensions (e.g., .html,.htm)

Collection Selection (previews):
${COLLECTION_SELECTION_FLAGS_HELP}

Other:
  --version                             Print the version of this package and exit
  --non-interactive                     Never ask a question (also on when CI is set)
  --verbose                             Enable verbose output
  -h, --help                            Show help
`);
}

export type InitAppOptions = {
  outputDir: string | undefined,
  rootDir: string | undefined,
  publicDir: string | undefined,
  staticDirs: string[],
  staticPublisherWorkingDir: string | undefined,
  spa: string | undefined,
  notFoundPage: string | undefined,
  autoIndex: string[],
  autoExt: string[],
  name: string,
  author: string,
  description: string,
  serviceId: string | undefined,
  publishId: string | undefined,
  defaultCollectionName: string | undefined,
  storageMode: string | undefined,
  kvStoreName: string | undefined,
  s3Region: string | undefined,
  s3Bucket: string | undefined,
  s3Endpoint: string | undefined,
  template: string,
};

const defaultOptions: InitAppOptions = {
  outputDir: undefined,
  rootDir: undefined,
  publicDir: undefined,
  staticDirs: [],
  staticPublisherWorkingDir: undefined,
  spa: undefined,
  notFoundPage: undefined,
  autoIndex: [ 'index.html', 'index.htm' ],
  autoExt: [ '.html', '.htm' ],
  author: DEFAULT_APP_INFO.author,
  name: DEFAULT_APP_INFO.name,
  description: DEFAULT_APP_INFO.description,
  serviceId: undefined,
  publishId: undefined,
  defaultCollectionName: undefined,
  storageMode: undefined,
  kvStoreName: undefined,
  s3Region: undefined,
  s3Bucket: undefined,
  s3Endpoint: undefined,
  template: DEFAULT_APP_TEMPLATE_NAME,
};

function buildOptions(
  packageJson: PackageJson | null,
  commandLineOptions: CommandLineOptions,
): InitAppOptions {

  // Applied in this order for proper overriding
  // 1. defaults
  // 2. package.json
  // 3. command-line args

  const options = structuredClone(defaultOptions);

  // Only string values: in a package.json, author can also be an object.
  if (typeof packageJson?.name === 'string') {
    options.name = packageJson.name;
  }
  if (typeof packageJson?.author === 'string') {
    options.author = packageJson.author;
  }
  if (typeof packageJson?.description === 'string') {
    options.description = packageJson.description;
  }

  {
    let outputDir: string | undefined;
    const outputDirValue = commandLineOptions['output'];
    if (outputDirValue == null || typeof outputDirValue === 'string') {
      outputDir = outputDirValue;
    }
    if (outputDir !== undefined) {
      options.outputDir = outputDir;
    }
  }

  {
    let rootDir: string | undefined;
    const rootDirValue = commandLineOptions['root-dir'];
    if (rootDirValue == null || typeof rootDirValue === 'string') {
      rootDir = rootDirValue;
    }
    if (rootDir !== undefined) {
      options.rootDir = rootDir;
    }
  }

  {
    let publicDir: string | undefined;
    const publicDirValue = commandLineOptions['public-dir'];
    if (publicDirValue == null || typeof publicDirValue === 'string') {
      publicDir = publicDirValue;
    }
    if (publicDir !== undefined) {
      options.publicDir = publicDir;
    }
  }

  {
    let staticDirs: string[] | undefined;
    const staticDirsValue = commandLineOptions['static-dir'];

    const asArray = Array.isArray(staticDirsValue) ? staticDirsValue : [ staticDirsValue ];
    if (asArray.every((x: any) => typeof x === 'string')) {
      staticDirs = asArray;
    }
    if (staticDirs !== undefined) {
      options.staticDirs = staticDirs;
    }
  }

  {
    let staticPublisherWorkingDir: string | undefined;
    const staticPublisherWorkingDirValue = commandLineOptions['static-publisher-working-dir'];
    if (staticPublisherWorkingDirValue == null || typeof staticPublisherWorkingDirValue === 'string') {
      staticPublisherWorkingDir = staticPublisherWorkingDirValue;
    }
    if (staticPublisherWorkingDir !== undefined) {
      options.staticPublisherWorkingDir = staticPublisherWorkingDir;
    }
  }

  {
    let spa: string | undefined;
    const spaValue = commandLineOptions['spa'];
    if (spaValue === null) {
      // If 'spa' is provided with a null value, then the flag was provided
      // with no value. Assumed to be './index.html' relative to the public directory.
      spa = '[public-dir]/index.html';
      console.log('--spa provided, but no value specified.  Assuming ' + spa);
    } else if (spaValue == null || typeof spaValue === 'string') {
      spa = spaValue;
    }
    if (spa !== undefined) {
      options.spa = spa;
    }
  }

  {
    let notFoundPage: string | undefined;
    const notFoundPageValue = commandLineOptions['not-found-page'];
    if (notFoundPageValue === null) {
      // If 'spa' is provided with a null value, then the flag was provided
      // with no value. Assumed to be './404.html' relative to the public directory.
      notFoundPage = '[public-dir]/404.html';
      console.log('--not-found-page provided, but no value specified.  Assuming ' + notFoundPage);
    } else if (notFoundPageValue == null || typeof notFoundPageValue === 'string') {
      notFoundPage = notFoundPageValue;
    }
    if (notFoundPage !== undefined) {
      options.notFoundPage = notFoundPage;
    }
  }

  {
    let autoIndex: string[] | undefined;
    const autoIndexValue = commandLineOptions['auto-index'];

    const asArray = Array.isArray(autoIndexValue) ? autoIndexValue : [ autoIndexValue ];
    if (asArray.every((x: any) => typeof x === 'string')) {

      autoIndex = (asArray as string[]).reduce<string[]>((acc, entry) => {

        const segments = entry
          .split(',')
          .map(x => x.trim())
          .filter(x => Boolean(x));

        for (const segment of segments) {
          acc.push(segment);
        }

        return acc;
      }, []);

    }
    if (autoIndex !== undefined) {
      options.autoIndex = autoIndex;
    }
  }

  {
    let autoExt: string[] | undefined;
    const autoExtValue = commandLineOptions['auto-ext'];

    const asArray = Array.isArray(autoExtValue) ? autoExtValue : [ autoExtValue ];
    if (asArray.every((x: any) => typeof x === 'string')) {

      autoExt = (asArray as string[]).reduce<string[]>((acc, entry) => {

        const segments = entry
          .split(',')
          .map(x => x.trim())
          .filter(x => Boolean(x))
          .map(x => !x.startsWith('.') ? '.' + x : x);

        for (const segment of segments) {
          acc.push(segment);
        }

        return acc;
      }, []);

    }
    if (autoExt !== undefined) {
      options.autoExt = autoExt;
    }
  }

  {
    let name: string | undefined;
    const nameValue = commandLineOptions['name'];
    if (nameValue == null || typeof nameValue === 'string') {
      name = nameValue;
    }
    if (name !== undefined) {
      options.name = name;
    }
  }

  {
    let author: string | undefined;
    const authorValue = commandLineOptions['author'];
    if (authorValue == null || typeof authorValue === 'string') {
      author = authorValue;
    }
    if (author !== undefined) {
      options.author = author;
    }
  }

  {
    let description: string | undefined;
    const descriptionValue = commandLineOptions['description'];
    if (descriptionValue == null || typeof descriptionValue === 'string') {
      description = descriptionValue;
    }
    if (description !== undefined) {
      options.description = description;
    }
  }

  {
    const defaultCollectionNameValue = commandLineOptions['default-collection-name'];
    if (typeof defaultCollectionNameValue === 'string') {
      options.defaultCollectionName = defaultCollectionNameValue;
    }
  }

  {
    const templateValue = commandLineOptions['template'];
    if (typeof templateValue === 'string') {
      options.template = templateValue;
    }
  }

  {
    let serviceId: string | undefined;
    const serviceIdValue = commandLineOptions['service-id'];
    if (serviceIdValue == null || typeof serviceIdValue === 'string') {
      serviceId = serviceIdValue;
    }
    if (serviceId !== undefined) {
      options.serviceId = serviceId;
    }
  }

  {
    let publishId: string | undefined;
    const publishIdValue = commandLineOptions['publish-id'];
    if (publishIdValue == null || typeof publishIdValue === 'string') {
      publishId = publishIdValue;
    }
    if (publishId !== undefined) {
      options.publishId = publishId;
    }
  }

  {
    let storageMode: string | undefined;
    const storageModeValue = commandLineOptions['storage-mode'];
    if (storageModeValue == null || typeof storageModeValue === 'string') {
      storageMode = storageModeValue;
    }
    if (storageMode !== undefined) {
      options.storageMode = storageMode;
    }
  }

  {
    let kvStoreName: string | undefined;
    const kvStoreNameValue = commandLineOptions['kv-store-name'];
    if (kvStoreNameValue == null || typeof kvStoreNameValue === 'string') {
      kvStoreName = kvStoreNameValue;
    }
    if (kvStoreName !== undefined) {
      options.kvStoreName = kvStoreName;
    }
  }

  {
    let s3Region: string | undefined;
    const s3RegionValue = commandLineOptions['s3-region'];
    if (s3RegionValue == null || typeof s3RegionValue === 'string') {
      s3Region = s3RegionValue;
    }
    if (s3Region !== undefined) {
      options.s3Region = s3Region;
    }
  }

  {
    let s3Bucket: string | undefined;
    const s3BucketValue = commandLineOptions['s3-bucket'];
    if (s3BucketValue == null || typeof s3BucketValue === 'string') {
      s3Bucket = s3BucketValue;
    }
    if (s3Bucket !== undefined) {
      options.s3Bucket = s3Bucket;
    }
  }

  {
    let s3Endpoint: string | undefined;
    const s3EndpointValue = commandLineOptions['s3-endpoint'];
    if (s3EndpointValue == null || typeof s3EndpointValue === 'string') {
      s3Endpoint = s3EndpointValue;
    }
    if (s3Endpoint !== undefined) {
      options.s3Endpoint = s3Endpoint;
    }
  }

  return options;

}

const PUBLIC_DIR_TOKEN = '[public-dir]';
function processPublicDirToken(filepath: string, publicDir: string) {
  if (!filepath.startsWith(PUBLIC_DIR_TOKEN)) {
    return path.resolve(filepath);
  }

  const processedPath = '.' + filepath.slice(PUBLIC_DIR_TOKEN.length);
  return path.resolve(publicDir, processedPath)
}

export async function action(actionArgs: string[]) {

  const optionDefinitions: OptionDefinition[] = [
    { name: 'verbose', type: Boolean },

    // Storage mode for content storage. Can be "kv-store" or "s3".
    { name: 'storage-mode', type: String, defaultValue: 'kv-store', },

    // If storage-mode=kv-store, then:

    //   Required. The name of a Fastly KV Store to hold the content assets.
    //   It is also added to the fastly.toml that is generated.
    { name: 'kv-store-name', type: String, },

    // If storage-mode=s3, then:

    //   Required. Region of the S3-compatible bucket.
    { name: 's3-region', type: String, },

    //   Required. Bucket of the S3-compatible bucket.
    { name: 's3-bucket', type: String, },

    //   Optional. Custom endpoint of the S3-compatible bucket, if necessary.
    { name: 's3-endpoint', type: String, },

    // Output directory. "Required" (if not specified, then defaultValue is used).
    { name: 'output', alias: 'o', type: String, defaultValue: './compute-js', },

    // Name of the application, to be inserted into fastly.toml
    { name: 'name', type: String, },

    // Description of the application, to be inserted into fastly.toml
    { name: 'description', type: String, },

    // Name of the author, to be inserted into fastly.toml
    { name: 'author', type: String, },

    // Fastly Service ID to be added to the fastly.toml that is generated.
    { name: 'service-id', type: String },

    // The template of the app's code.
    { name: 'template', type: String, },

    // The collection to serve when no collection is selected.
    // If not provided, the default value of 'live' is used.
    { name: 'default-collection-name', type: String, },

    // Required. The 'root' directory for the publishing.
    // All assets are expected to exist under this root. Required.
    // For backwards compatibility, if this value is not provided,
    // then the value of 'public-dir' is used.
    { name: 'root-dir', type: String, },

    // Publish ID to be used as a prefix for all KV Store entries.
    // If not provided, the default value of 'default' is used.
    { name: 'publish-id', type: String, },

    // The 'static publisher working directory' is the directory under the Compute
    // application where asset files are written in preparation for upload to the
    // KV Store and for serving for local mode.
    { name: 'static-publisher-working-dir', type: String, },

    // The 'public' directory. The Publisher Server will
    // resolve requests relative to this directory. If not specified,
    // defaults to the same value as 'root-dir'. See README for
    // details.
    { name: 'public-dir', type: String, },

    // Directories to specify as containing 'static' files. The
    // Publisher Server will serve files from these directories
    // with a long TTL.
    { name: 'static-dir', type: String, multiple: true, },

    // Path to a file to be used to serve in a SPA application.
    // The Publisher Server will serve this file with a 200 status code
    // when the request doesn't match a known file, and the accept
    // header includes text/html. You may use the '[public-dir]' token
    // if you wish to specify this as a relative path from the 'public-dir'.
    { name: 'spa', type: String, },

    // Path to a file to be used to serve as a 404 not found page.
    // The Publisher Server will serve this file with a 404 status code
    // when the request doesn't match a known file, and the accept
    // header includes text/html. You may use the '[public-dir]' token
    // if you wish to specify this as a relative path from the 'public-dir'.
    { name: 'not-found-page', type: String, },

    // List of files to automatically use as index, for example, index.html,index.htm
    // If a request comes in but the route does not exist, we check the route
    // plus a slash plus the items in this array.
    { name: 'auto-index', type: String, multiple: true, },

    // List of extensions to apply to a path name, for example, if
    // http://example.com/about is requested, we can respond with http://example.com/about.html
    { name: 'auto-ext', type: String, multiple: true, },

    // Collection selection. See util/collection-selection-flags.ts.
    { name: 'collection-selection', type: String, multiple: true, },
    { name: 'collection-allow', type: String, multiple: true, },
    { name: 'collection-on-missing', type: String, },
    { name: 'collection-noindex', type: String, },

    // Write the project file (a managed project) in place of the app.
    { name: 'managed', type: Boolean, },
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

  let packageJson;
  try {
    const packageJsonText = fs.readFileSync("./package.json", "utf-8");
    packageJson = JSON.parse(packageJsonText) as PackageJson;
  } catch {
    console.log("Can't read/parse package.json in current directory, making no assumptions!");
    packageJson = null;
  }

  const options = buildOptions(
    packageJson,
    parsed.commandLineOptions,
  );

  if (!isAppTemplateName(options.template)) {
    fail('usage', `Unknown template '${options.template}'.`);
    console.error(`  * Valid templates: ${APP_TEMPLATE_NAMES.join(', ')}`);
    return;
  }

  const { collectionSelection, errors: collectionSelectionErrors } = collectionSelectionFromFlags({
    sources: parsed.commandLineOptions['collection-selection'],
    allow: parsed.commandLineOptions['collection-allow'],
    onMissing: parsed.commandLineOptions['collection-on-missing'],
    noindex: parsed.commandLineOptions['collection-noindex'],
  });
  if (collectionSelectionErrors.length > 0) {
    for (const error of collectionSelectionErrors) {
      console.error(`❌ ${error}`);
    }
    recordFailure('usage', collectionSelectionErrors.join(' '));
    return;
  }

  // A managed project: the project dir is the current directory. The CLI
  // generates the app in .static-publish/app when it needs it.
  const managed = parsed.commandLineOptions['managed'] === true;
  const projectDir = path.resolve();

  const COMPUTE_JS_DIR = managed ? MANAGED_APP_DIR : options.outputDir;
  if (COMPUTE_JS_DIR == null) {
    fail('usage', "required parameter --output not provided.");
    return;
  }
  const computeJsDir = path.resolve(COMPUTE_JS_DIR);

  // Resolve the root dir, relative to current directory, and make sure it exists.
  const ROOT_DIR = options.rootDir;
  if (ROOT_DIR == null) {
    fail('usage', "required parameter --root-dir not provided.");
    return;
  }
  const rootDir = path.resolve(ROOT_DIR);
  if (!fs.existsSync(rootDir) || !fs.statSync(rootDir).isDirectory()) {
    fail('usage', `Specified root directory '${ROOT_DIR}' does not exist.`);
    console.error(`  * ${rootRelative(rootDir)} must exist and be a directory.`);
    return;
  }

  if (options.publicDir != null) {
    console.log(`⚠️ Warning: --public-dir is deprecated, and a future version will remove it.`);
    console.log(`  * Use only --root-dir. Requests then map to the files under --root-dir.`);
  }

  // Resolve the public dir as well. If it's not specified, we use the root directory.
  const PUBLIC_DIR = options.publicDir ?? ROOT_DIR;
  const publicDir = path.resolve(PUBLIC_DIR);
  if (!fs.existsSync(publicDir) || !fs.statSync(publicDir).isDirectory()) {
    fail('usage', `Specified public directory '${PUBLIC_DIR}' does not exist.`);
    console.error(`  * ${rootRelative(publicDir)} must exist and be a directory.`);
    return;
  }

  // Public dir must be inside the root dir.
  if (!publicDir.startsWith(rootDir)) {
    fail('usage', `Specified public directory '${PUBLIC_DIR}' is not under the asset root directory.`);
    console.error(`  * ${rootRelative(publicDir)} must be under ${rootRelative(rootDir)}`);
    return;
  }

  // Static dirs must be inside the public dir.
  const STATIC_DIRS = options.staticDirs;
  const staticDirs: string[] = [];
  for (const STATIC_DIR of STATIC_DIRS) {
    // For backwards compatibility, these values can start with [public-dir]
    const staticDir = processPublicDirToken(STATIC_DIR, publicDir);
    if (!staticDir.startsWith(publicDir)) {
      console.log(`⚠️ Ignoring static directory '${STATIC_DIR}'`);
      console.log(`  * ${rootRelative(staticDir)} is not under ${rootRelative(publicDir)}`);
      continue;
    }
    if (!fs.existsSync(staticDir) || !fs.statSync(staticDir).isDirectory()) {
      console.log(`⚠️ Ignoring static directory '${STATIC_DIR}'`);
      console.log(`  * ${rootRelative(staticDir)} does not exist or is not a directory.`);
      continue;
    }
    staticDirs.push(staticDir);
  }

  // Static Publisher Working Root Dir must be under the current dir
  // This comes in relative to cwd.
  const STATIC_PUBLISHER_WORKING_DIR = options.staticPublisherWorkingDir ??
    path.resolve(managed ? projectDir : computeJsDir, './static-publisher');
  const staticPublisherWorkingDir = path.resolve(STATIC_PUBLISHER_WORKING_DIR);
  if (managed) {
    // In a managed project, the working dir is relative to the project file.
    const workingDirError = checkStaticPublisherWorkingDir(dotRelative(projectDir, staticPublisherWorkingDir).split(path.sep).join('/'));
    if (workingDirError != null || staticPublisherWorkingDir.startsWith(path.resolve(projectDir, '.static-publish') + path.sep)) {
      fail('usage', `Specified static publisher working directory '${rootRelative(staticPublisherWorkingDir)}' is not valid.`);
      console.error(`  * It must not be the project directory, a directory above it, or in .static-publish.`);
      return;
    }
  } else if (
    !staticPublisherWorkingDir.startsWith(computeJsDir) ||
    staticPublisherWorkingDir === computeJsDir ||
    staticPublisherWorkingDir === path.resolve(computeJsDir, './bin') ||
    staticPublisherWorkingDir === path.resolve(computeJsDir, './pkg') ||
    staticPublisherWorkingDir === path.resolve(computeJsDir, './src') ||
    staticPublisherWorkingDir === path.resolve(computeJsDir, './node_modules')
  ) {
    fail('usage', `Specified static publisher working directory '${rootRelative(staticPublisherWorkingDir)}' must be under ${rootRelative(computeJsDir)}.`);
    console.error(`  It also must not be bin, pkg, src, or node_modules.`);
    return;
  }

  // SPA and Not Found are relative to the asset root dir.

  const SPA = options.spa;
  let spaFilename: string | undefined;
  if (SPA != null) {
    // If it starts with [public-dir], then resolve it relative to public directory.
    spaFilename = processPublicDirToken(SPA, publicDir);
    // At any rate it must exist under the root directory
    if (!spaFilename.startsWith(rootDir)) {
      fail('usage', `Specified SPA file '${SPA}' is not under the asset root directory.`);
      console.error(`  * ${rootRelative(spaFilename)} must be under ${rootRelative(rootDir)}`);
      console.error(`  Give the path from the current directory, for example ${rootRelative(rootDir)}/index.html.`);
      return;
    }
    if (!fs.existsSync(spaFilename)) {
      fail('usage', `Specified SPA file '${SPA}' does not exist.`);
      console.error(`  * ${rootRelative(spaFilename)} does not exist.`);
      return;
    }
  }

  const NOT_FOUND_PAGE = options.notFoundPage;
  let notFoundPageFilename: string | undefined;
  if (NOT_FOUND_PAGE != null) {
    // If it starts with [public-dir], then resolve it relative to public directory.
    notFoundPageFilename = processPublicDirToken(NOT_FOUND_PAGE, publicDir);
    // At any rate it must exist under the root directory
    if (!notFoundPageFilename.startsWith(rootDir)) {
      fail('usage', `Specified Not Found file '${NOT_FOUND_PAGE}' is not under the asset root directory.`);
      console.error(`  * ${rootRelative(notFoundPageFilename)} must be under ${rootRelative(rootDir)}`);
      console.error(`  Give the path from the current directory, for example ${rootRelative(rootDir)}/404.html.`);
      return;
    }
    if (!fs.existsSync(notFoundPageFilename)) {
      fail('usage', `Specified Not Found file '${NOT_FOUND_PAGE}' does not exist.`);
      console.error(`  * ${rootRelative(notFoundPageFilename)} does not exist.`);
      return;
    }
  } else {
    // Without --not-found-page, use 404.html in the public directory if it exists.
    const defaultNotFoundPageFilename = processPublicDirToken('[public-dir]/404.html', publicDir);
    if (fs.existsSync(defaultNotFoundPageFilename)) {
      notFoundPageFilename = defaultNotFoundPageFilename;
    }
  }

  const autoIndex = options.autoIndex;
  const autoExt = options.autoExt;

  const exists = !managed && fs.existsSync(computeJsDir);
  if(exists) {
    fail('usage', `'${COMPUTE_JS_DIR}' directory already exists!`);
    console.error(`  You should not run this command if this directory exists.`);
    console.error(`  If you need to re-scaffold the static publisher Compute App,`);
    console.error(`  delete the following directory and then try again:`);
    console.error(`  ${rootRelative(computeJsDir)}`);
    return;
  }

  const author = options.author;
  const name = options.name;
  const description = options.description;
  const fastlyServiceId = options.serviceId;
  const storageMode = options.storageMode;
  if (!(storageMode === 'kv-store' || storageMode === 's3')) {
    fail('usage', `parameter --storage-mode must be set to 'kv-store' or 's3'.`);
    return;
  }

  const kvStoreName = options.kvStoreName;
  const s3Region = options.s3Region;
  const s3Bucket = options.s3Bucket;
  let s3EndpointUrl: URL | undefined;
  let s3EndpointGenerated = false;

  if (storageMode === 'kv-store') {
    if (kvStoreName == null) {
      fail('usage', `required parameter --kv-store-name not provided.`);
      return;
    }
  } else if (storageMode === 's3') {
    if (s3Region == null) {
      fail('usage', `required parameter --s3-region not provided.`);
      return;
    }
    if (s3Bucket == null) {
      fail('usage', `required parameter --s3-bucket not provided.`);
      return;
    }
    let s3Endpoint = options.s3Endpoint;
    if (s3Endpoint == null || s3Endpoint === '') {
      // Without an endpoint, the bucket is on AWS. The app needs its host name
      // for the backend in the Compute service.
      const hostname = findHostnameForAwsS3RegionAndBucket(s3Region, s3Bucket);
      if (hostname == null) {
        fail('usage', `The bucket name '${s3Bucket}' has a dot, so it cannot be a host name of AWS S3 under HTTPS. Set --s3-endpoint, for example --s3-endpoint=https://s3.${s3Region}.amazonaws.com. Then the bucket is in the path of the URL.`);
        return;
      }
      s3Endpoint = hostname;
      console.log('✅ S3 endpoint resolved:', s3Endpoint);
      s3EndpointUrl = new URL(`https://${s3Endpoint}/`);
      s3EndpointGenerated = true;
    } else {
      if (!(/^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(s3Endpoint))) {
        s3Endpoint = `https://${s3Endpoint}`;
      }
      // Check if s3Endpoint is a full URL or just a domain name
      try {
        s3EndpointUrl = new URL(s3Endpoint);
      } catch {
        fail('usage', `Unable to parse '${s3Endpoint}' as a valid URL.`);
        return;
      }
    }
  }
  let publishId = options.publishId;
  if (publishId == null) {
    publishId = 'default';
  }

  const defaultCollectionName = options.defaultCollectionName ?? 'live';
  if (!isValidCollectionName(defaultCollectionName)) {
    fail('collection-name-invalid', `parameter --default-collection-name is not a valid collection name: '${defaultCollectionName}'.`);
    console.error(`  * ${COLLECTION_NAME_RULE}`);
    return;
  }

  console.log('');
  console.log('Compute Application Settings');
  console.log('----------------------------');
  console.log('Compute Application Output Dir :', rootRelative(computeJsDir));
  console.log('name                           :', name);
  console.log('author                         :', author);
  console.log('description                    :', description);
  console.log('Service ID                     :', fastlyServiceId ?? '(None)');
  console.log('Template                       :', options.template);

  if (storageMode === 'kv-store') {
    console.log('Storage Mode                   : Fastly KV Store');
    console.log('KV Store Name                  :', kvStoreName);
  } else if (storageMode === 's3') {
    console.log('Storage Name                   : S3 (or compatible) storage');
    console.log('S3 Region                      :', s3Region);
    console.log('S3 Bucket                      :', s3Bucket);
    console.log('S3 Endpoint                    :', String(s3EndpointUrl));
    if (s3EndpointGenerated) {
      console.log('                                 (Generated)');
    }
  }

  console.log('Default Collection Name        :', defaultCollectionName);
  console.log('Publish ID                     :', publishId);

  console.log('');
  console.log('Publish Settings');
  console.log('----------------');
  console.log('Publish Root Dir               :', rootRelative(rootDir));
  console.log('Publisher Working Dir          :', rootRelative(staticPublisherWorkingDir));

  console.log('');
  console.log('Publisher Server Settings');
  console.log('-------------------------');
  console.log('Server Public Dir              :', rootRelative(publicDir));
  console.log('SPA                            :', spaFilename != null ? rootRelative(spaFilename) : '(None)');
  console.log('404 Page                       :', notFoundPageFilename != null ? rootRelative(notFoundPageFilename) : '(None)');
  console.log('Auto-Index                     :', autoIndex.length > 0 ? autoIndex : '(None)')
  console.log('Auto-Ext                       :', autoExt.length > 0 ? autoExt : '(None)')
  console.log('Static Files Dir               :', staticDirs.length > 0 ? staticDirs.map(rootRelative) : '(None)');
  console.log('Collection Selection           :', collectionSelection != null ? collectionSelection.sources.map(x => x.type).join(', ') : '(None)');

  console.log('');

  const appConfig: AppConfig = {
    appDir: computeJsDir,
    name,
    author,
    description,
    serviceId: fastlyServiceId,
    storage: storageMode === 'kv-store' ?
      { mode: 'kv-store', kvStoreName: kvStoreName! } :
      { mode: 's3', region: s3Region!, bucket: s3Bucket!, endpointUrl: String(s3EndpointUrl), endpointGenerated: s3EndpointGenerated },
    publishId,
    defaultCollectionName,
    staticPublisherWorkingDir,
    rootDir,
    publicDir,
    staticDirs,
    spaFilename,
    notFoundPageFilename,
    autoIndex,
    autoExt,
    staticPublishVersionSpec: findComputeJsStaticPublisherVersion(packageJson),
    template: loadAppTemplate(options.template),
    // The hono template: the folder of the plugins is in the directory where
    // scaffold runs (next to the app, or next to the project file).
    ...(options.template === 'hono' ? { build: { hono: { composeDir: path.resolve('hono-compose') } } } : {}),
    generatedFrom: {
      template: options.template,
      staticPublishVersion: getOwnVersion(),
      generatedAt: new Date().toISOString().slice(0, 10),
    },
    collectionSelection,
  };

  if (managed) {
    writeManagedProject(appConfig, projectDir);
    // The app is not installed yet, so template init uses the versions of the
    // template's lockfile.
    if (templateHasInit(options.template)) {
      await runTemplateInit({ templateName: options.template, rc: {}, baseDir: projectDir, appNodeModulesDir: undefined });
    }
    return;
  }

  console.log("Initializing Compute Application in " + computeJsDir + "...");
  fs.mkdirSync(computeJsDir);

  const resourceFiles = generateApp(appConfig);

  // Write out the files
  for (const [filename, content] of Object.entries(resourceFiles)) {
    const filePath = path.resolve(computeJsDir, filename);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, content, 'utf-8');
  }

  console.log("🚀 Compute application created!");

  console.log('Installing dependencies...');
  console.log(`npm --prefix ${COMPUTE_JS_DIR} install`);
  child_process.spawnSync('npm', [ '--prefix', COMPUTE_JS_DIR, 'install' ], { stdio: 'inherit' });
  console.log('');

  // The folder of the template (for the hono template: hono-compose/, next
  // to the app). It is in the directory where scaffold runs.
  if (templateHasInit(options.template)) {
    await runTemplateInit({
      templateName: options.template,
      rc: {},
      baseDir: path.resolve(),
      appNodeModulesDir: path.resolve(computeJsDir, 'node_modules'),
    });
  }

  if (storageMode === 'kv-store') {
    console.log(`
To run your Compute application locally:

  cd ${COMPUTE_JS_DIR}
  npm run dev:publish
  npm run dev:start  

To build and deploy to your Compute service:

  cd ${COMPUTE_JS_DIR}
  npm run fastly:deploy
  FASTLY_API_TOKEN=xxxx npm run fastly:publish

  fastly:publish reads the API token only from FASTLY_API_TOKEN or --fastly-api-token,
  not from your Fastly CLI profile. To use the token of the Fastly CLI, type:
    FASTLY_API_TOKEN=$(npx fastly auth token) npm run fastly:publish

`);
  } else if (storageMode === 's3') {
    console.log(`
To publish your content to your S3-compatible bucket

  Ensure that your S3-compatible bucket already exists:
    Region:    ${s3Region}
    Bucket:    ${s3Bucket}
    Endpoint:  ${String(s3EndpointUrl)}

  Using an access key ID and secret access key for S3, type:
    cd ${COMPUTE_JS_DIR}
    S3_ACCESS_KEY_ID=xxxx S3_SECRET_ACCESS_KEY=xxxx npm run s3:publish

To run your Compute application locally

  Run the following commands:
    cd ${COMPUTE_JS_DIR}
    S3_ACCESS_KEY_ID=xxxx S3_SECRET_ACCESS_KEY=xxxx npm run dev:start  

To build and deploy to your Compute service:

  The application reads the S3 credentials from the Secret Store that has the resource
  link name 'S3_CREDENTIALS' on the service. The Secret Store can have a different name.
  To use another resource link name, set s3.secretStoreLinkName in static-publish.rc.js.

  To deploy to an existing service, do these steps first:
    1. Create a Secret Store with the values 'S3_ACCESS_KEY_ID' and 'S3_SECRET_ACCESS_KEY'.
       Give it a name that tells what it is for.
    2. Link the Secret Store to the service, with the resource link name 'S3_CREDENTIALS'.
       If the service already has a link with this name, make sure that it points to
       this Secret Store.

  Run the following commands:
    cd ${COMPUTE_JS_DIR}
    npm run fastly:deploy

  When the Fastly CLI creates a new service, it creates a Secret Store named
  'S3_CREDENTIALS', links it to the service with the same name, and prompts you for
  the values 'S3_ACCESS_KEY_ID' and 'S3_SECRET_ACCESS_KEY'.

  If a Secret Store named 'S3_CREDENTIALS' already exists, the Fastly CLI asks for a
  different name. If you leave it empty, it uses the existing Secret Store. If you give
  a different name, the Fastly CLI uses it for the resource link too. Then set
  s3.secretStoreLinkName in static-publish.rc.js to that name, and deploy again.

  After the deploy, fastly.toml has the service ID, so s3:publish also purges the
  service's cache. For this purge, s3:publish needs FASTLY_API_TOKEN too.

`);
  }
}

// The lines that scaffold --managed adds to the .gitignore of the project dir.
const GITIGNORE_COMMENT = '# @fastly/compute-js-static-publish';

// A line is present also without its leading or trailing '/': for example,
// 'node_modules' in the file also ignores the directory of '/node_modules/'.
const gitignoreKey = (line: string) => line.trim().replace(/^\//, '').replace(/\/$/, '');

export function addGitignoreLines(existing: string | null, lines: string[]): { content: string, added: string[] } {
  const present = new Set((existing ?? '').split(/\r?\n/).map(gitignoreKey));
  const added = lines.filter(line => !present.has(gitignoreKey(line)));
  if (added.length === 0) {
    return { content: existing ?? '', added };
  }
  let content = existing ?? '';
  if (content !== '' && !content.endsWith('\n')) {
    content += '\n';
  }
  if (content !== '') {
    content += '\n';
  }
  content += [ GITIGNORE_COMMENT, ...added ].join('\n') + '\n';
  return { content, added };
}

function writeManagedProject(appConfig: AppConfig, projectDir: string) {
  const projectFile = newProjectFileName(projectDir);
  const projectFilePath = path.resolve(projectDir, projectFile);
  fs.writeFileSync(projectFilePath, renderProjectFile(appConfig, projectDir, getOwnVersion()), 'utf-8');
  console.log(`🚀 Managed project created: ${rootRelative(projectFilePath)}`);

  // Ignore the node_modules of the project (this package can be a dev
  // dependency of the project), the generated app, and the working dir. Never
  // change the customer's lines.
  const gitignorePath = path.resolve(projectDir, '.gitignore');
  const existing = fs.existsSync(gitignorePath) ? fs.readFileSync(gitignorePath, 'utf-8') : null;
  const workingDir = path.relative(projectDir, appConfig.staticPublisherWorkingDir).split(path.sep).join('/');
  const lines = [ '/node_modules/', '/.static-publish/' ];
  if (!workingDir.startsWith('..')) {
    lines.push(`/${workingDir}/`);
  }
  const { content, added } = addGitignoreLines(existing, lines);
  if (added.length > 0) {
    fs.writeFileSync(gitignorePath, content, 'utf-8');
    console.log(`✔️ Added to ${existing == null ? 'a new ' : ''}.gitignore: ${added.join(', ')}`);
  }

  console.log(`
The Static Publisher CLI manages a Compute app based on ${projectFile}.
Commit ${projectFile} to source control.
Do NOT commit the .static-publish/ directory.

It is recommended that you pin the version of the Static Publisher CLI in your project.
If this directory does not have a package.json file, create one using 'npm init -y' first,
then type:

  npm install --save-dev @fastly/compute-js-static-publish@${getOwnVersion()}

To preview your site locally, from this directory:

  ${cliCommand()} publish-content --local
  ${cliCommand()} dev

To deploy the app, and then publish your content to the service (both need
FASTLY_API_TOKEN):

  ${cliCommand()} deploy
  ${cliCommand()} publish-content
`);
}
