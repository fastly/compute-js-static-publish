# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

This file does not list v7 releases after 7.0.8, or v6 releases after 6.3.0. For those, see `CHANGELOG.md` in the [v7 branch](https://github.com/fastly/compute-js-static-publish/blob/v7/CHANGELOG.md) and in the [v6 branch](https://github.com/fastly/compute-js-static-publish/blob/v6/CHANGELOG.md).

## [unreleased]

### Added

- Support for `hono` 5. The peer dependency of this package is now `hono` 4 or 5.

### Changed

- The `hono` template uses `hono` 5 and `@fastly/hono-fastly-compute` 0.5. A managed project gets the versions of its template, so `upgrade` moves a managed `hono` project to `hono` 5. Before you upgrade, check your plugins against the [`hono` 5 migration guide](https://github.com/honojs/hono/blob/main/docs/MIGRATION.md#v413x-to-v500). The signed cookies that `hono` 4 made are not valid with `hono` 5. For example, visitors of the OAuth example must sign in again. An ejected app keeps its own `hono` version.

## [8.1.1] - 2026-11-28

### Security

- `hono` template: the generated app uses `hono` 4.13.23 or later. It has the fixes for the advisories GHSA-656w-x92q-369m and GHSA-586x-c76g-h528.

### Fixed

- `hono` template: the plugins in `hono-compose/` are now in the order of the value of their number prefix, so `99-` comes before `100-`, and `2-` before `10-`. In 8.1.0, the order was the text order of the file names, so `100-` came before `99-`, and `10-` before `2-`. Files without a number prefix still come after the files with one. **This can change the order of your plugins:** if they have number prefixes of different lengths, check the order after you upgrade.

## [8.1.0] - 2026-11-27

### Added

- **Managed projects.** `scaffold --managed` writes only `static-publish.project.js`, and the CLI generates the app from it. The new commands `dev`, `deploy`, `status`, `upgrade`, and `eject` work with it. `deploy` deploys only when the generated app changed, and the first deploy makes the service and writes its ID into the project file. `eject` converts the project into an ejected app that you own. See [Managed and ejected apps](https://github.com/fastly/compute-js-static-publish/blob/main/README.md#managed-and-ejected-apps). `MIGRATING.md` has the steps to move an app to managed mode.
- **Previews.** `collectionSelection` in `static-publish.rc.js` (or in the project file) selects the collection of each request, by `host`, `path`, `query`, `cookie`, or `header`. A preview response gets `X-Robots-Tag: noindex`, and `Cache-Control: private` unless the URL names the collection. `onMissing` gives a `404` or the default collection for a collection that does not exist. The `plain` app uses it, and `scaffold` has the flags `--collection-selection`, `--collection-allow`, `--collection-on-missing`, and `--collection-noindex`. See [Previews](https://github.com/fastly/compute-js-static-publish/blob/main/README.md#-previews-collection-selection).
- **Hidden files.** `hiddenItems` in `publish-content.config.js`, or `{ hidden: true }` from `assetInclusionTest`, publishes files that the server does not serve for a request. Your code reads them with `getMatchingAsset(key, { includeHidden: true })`. The SPA file and the 404 page can be hidden. Hidden is not access control. **Deploy your app with 8.1 before you publish hidden files:** an app built with 8.0 does not serve a collection that has hidden files. See [Hidden files](https://github.com/fastly/compute-js-static-publish/blob/main/README.md#hidden-files).
- **Hono.** The `hono` template (`--template=hono`, or `managed.template: 'hono'`) is a TypeScript Hono app. Its plugin modules in `hono-compose/` (`definePlugin()`) add middleware and routes, with options and bindings from `templateOptions.hono`. `template init` makes the folder. For any Hono app, `@fastly/compute-js-static-publish/hono` has `serveStatic()`, `serveFallback()`, `selectCollection()`, and other helpers. It replaces `@fastly/hono-compute-js-static-publish`, and `MIGRATING.md` has the steps. The repository has examples of plugins in `examples/hono/`: GRIP streaming and OAuth login. See [Using Hono](https://github.com/fastly/compute-js-static-publish/blob/main/README.md#-using-hono).
- **CI.** `--json` (one JSON object on stdout, with `schemaVersion: 1`), error codes, `--project-dir`, `--non-interactive` (also on when `CI` is set), and `--version`. The output never shows the value of an API token or of an S3 secret key. See [Using the CLI in CI](https://github.com/fastly/compute-js-static-publish/blob/main/README.md#-using-the-cli-in-ci).
- **Streaming response cache.** `serveRequestStreaming()`, `serveFallbackStreaming()`, and `serveCachedStreaming()` return `{ response, fillPromise }`. On a cache miss, the body goes to the visitor and into the cache at the same time. Pass `fillPromise` to `event.waitUntil()`. It needs `@fastly/js-compute` 4.2 or later on a Fastly service. The `plain` and `hono` templates use it. See [Streaming the response into the cache](https://github.com/fastly/compute-js-static-publish/blob/main/README.md#streaming-the-response-into-the-cache).
- **Scaffolding.** `scaffold --template` (`plain` or `hono`), `--default-collection-name`, [template hooks](https://github.com/fastly/compute-js-static-publish/blob/main/README.md#-template-hooks) (`scripts/template_<name>.js`), and `npm run dev:watch`. `scaffold` writes `generatedFrom` into `static-publish.rc.js`.
- **`PublisherServer`.** The options of `serveRequest()`: `collectionName`, `pathname`, `fallback`, `healthCheck`, `onMissing`, `status`, and `headers` (see [Options of `serveRequest()`](https://github.com/fastly/compute-js-static-publish/blob/main/README.md#options-of-serverequest)). `serveFallback()` serves the SPA file or the 404 page, after `serveRequest()` with `fallback: false`. Also `isCollectionAvailable()`, `{ applyAuto, includeHidden }` for `getMatchingAsset()`, and `{ response, length }` from the function of `serveCached()`. The types `ServeRequestOptions` and `ServeFallbackOptions` are exported.
- **S3 mode.** `s3.secretStoreLinkName` and `s3.fastlyBackendName` set the names of the Secret Store and of the backend in the generated `fastly.toml`.

### Changed

These changes can break something:

- The name of a new collection must be a DNS label: lowercase `a-z`, `0-9`, and `-`, from 1 to 63 characters, with no `-` at the start or the end. `publish-content`, `collections promote --to`, and `scaffold --default-collection-name` stop with an error for a new collection with another name. A collection that exists continues to work, with a warning.
- Exit codes: `1` when the operation failed and a retry can help, and `2` for a usage or config error. Before, every error exited with `1`.
- `collectionSelector.fromCookie()`: the activate and reset paths redirect with `308`. Before, they used `302`. The activate path returns `400` for a collection name that is not a DNS label.
- `PublisherServer`: the fields `serverTiming`, `settingsCached`, and `assetEntryMapCache` are read-only (see Deprecated).

Other changes:

- S3-compatible storage is no longer a beta feature.
- The `src/index.js` of the `plain` app calls `serveRequest()` with `fallback: false`, then runs your code, and then calls `serveFallback()`. Thus your code runs for each request that no published file matches, also when the collection has a fallback page.
- A scaffolded app has `@fastly/compute-js-static-publish` in `dependencies`. It was in `devDependencies`.
- `PublisherServer` keeps the settings, the index, and the `Server-Timing` measurements for each request. A reused sandbox does not keep them from one request to the next.
- `staticPublisherWorkingDir` can be a path outside the directory of `static-publish.rc.js`, for example `../static-publisher`.
- A command that needs an app or a managed project stops with an error, in a directory that has neither. The error names the directories nearby that have one. Before, the CLI started to scaffold.
- `collections promote` from a collection that does not exist stops with a clear error (exit `2`). `collections delete` of a collection that does not exist says so, and succeeds.
- README: a GitHub Actions example that publishes a preview for each pull request.

### Updated

- Scaffolded apps and the apps of managed projects use `@fastly/js-compute` `^4.4.1` and `@fastly/cli` `^17.0.0`. Before, they used `^4.0.0` and `^16.0.0`.

### Deprecated

- `PublisherServer`: the fields `serverTiming`, `settingsCached`, and `assetEntryMapCache`. They are now read-only, and they return the state of the current request. An assignment to them throws a `TypeError` (and is a TypeScript error). Use `getServerConfig()` and `getAssetEntryMap()`. These fields will be removed in v9.

### Fixed

- `PublisherServer`: a request for the 404 page with a matching `If-None-Match` or `If-Modified-Since` got a `304` with no body. Now the response is always the `404` with the page.
- `scaffold` escapes the values that it writes into `fastly.toml`. Before, a `"` or a `\` in `--name`, `--description`, or `--author`, or a KV Store name such as `my.store`, gave a `fastly.toml` that was not valid.

## [8.0.3] - 2026-11-27

### Added

- `publish-content` also stores an index with 2,000 entries or more in parts, about 400 entries in each part, with the keys `<publishId>_parts_<hash>_<count>_<n>`. `PublisherServer` then reads only the part that has the path of a request. On a response-cache miss, this removes most of the time to read and parse a large index: for an index of 25,000 entries, about 70 ms became about 10 ms in a test. The full index is still stored, so an older `PublisherServer` serves the same content, and an older CLI can still `promote`, `clean`, and `update-expiration`. `clean` deletes the index parts that no index uses. `Server-Timing` has the new entry `index-part`.
- `StorageProvider.getEntry()` takes an optional third parameter, `options` (type `GetEntryOptions`). Its `ttl` sets how long, in seconds, a provider that caches what it reads keeps the entry.

### Changed

- S3 mode: the server keeps the files that it reads from storage in the Fastly cache for 1 year. It was 1 hour. With a response cache `maxAge` of 1 hour or more, a response-cache miss then usually also read the file from storage. The key of a file has the hash of its content, so a cached copy does not get out of date. The cached files have the new surrogate key `<publishId>-files`. A publish does not purge it. If a file or an index part does not exist in storage, the server removes the `404` from the cache of its POP at once, so that it is found when it is added. The settings and the index are still kept for 1 hour.

### Fixed

- `collections promote` and `collections update-expiration` (KV Store): the command sometimes stopped with `400 Bad request: must include valid content-length header` when it wrote the index of the collection. The command sent the index as a stream, with no `Content-Length`. Now it reads the index into memory and sends it with a `Content-Length`. In S3 mode, the commands now also send the index and the settings with a known length.
- `publish-content`, `collections promote`, and `collections delete`: an empty `service_id` in `fastly.toml` is now the same as no Service ID. The Fastly CLI writes `service_id = ""` when it removes a new service after the first deploy fails or is cancelled. The commands then tried to purge a service with an empty ID, and showed a warning.

## [8.0.2] - 2026-11-16

### Changed

- The npm package includes `CHANGELOG.md` and `MIGRATING.md`.
- `PublisherServer.setResponseCache()`: the default of `maxBodySize` is now 16 MiB. It was 8 MiB.
- Scaffolder: in the generated `src/index.js`, the place for your own code is before `serveRequest()`. It was after `serveRequest()`, where it did not run for a path that has no file when a 404 page or an SPA file is set.

### Fixed

- `collections promote` now purges the target collection, as `publish-content` and `collections delete` do. Before, after a promote (for example to `live`), the service could serve the old content of the target from the cache until it expired. The new options `--fastly-service-id` and `--purge-environment` work as in `publish-content`. If a Service ID is found, the command needs an API token, also in S3 mode, and stops before it writes anything if the token is missing. Thus in S3 mode, if your pipeline has a Service ID, set `FASTLY_API_TOKEN` for `collections promote` too.
- `collections promote --local`: the target collection got the index and settings files of the source collection. Thus a later `publish-content --local` to the source also changed the target, for example `live` after a promote from `staging`. Now the target has its own files. The KV Store and S3 modes were not affected.
- `scaffold --storage-mode s3` without `--s3-endpoint` (a bucket on AWS): the command stopped with an uncaught `CredentialsProviderError` when the computer had no usable AWS credentials. Now it computes the host name of the bucket (`<bucket>.s3.<region>.amazonaws.com`, the same host name that the server uses), with no credentials and no network. A bucket name with a dot needs `--s3-endpoint`, and the command says so.
- `PublisherServer` response cache: the request that caches a response now uses memory of about two times the body. Before, it used about four times the body. On a Fastly service, with `maxBodySize` set larger than the default, a response of 32 MiB caused a `500` for that request. With a response of 48 MiB, other requests that waited for the same response also got a `200` with an empty body.
- `publish-content` (KV Store): a chunk of a file larger than 20 MiB was sometimes uploaded with only part of its bytes, without an error, because the command read the chunk file before it was completely written. The server then could not serve the file, and later publishes did not upload the chunk again, because its key was in storage. Now the command writes each chunk completely before it uploads it. Also, it compares the stored size of each chunk with the correct size, and uploads a chunk with a different size again. To repair a file that has a short chunk, publish again with this version.
- `publish-content` (KV Store): for a file that is an exact multiple of 20 MiB, the command made the chunk files again at each publish.
- `PublisherServer`: when no file matches a request, the server serves the SPA file or the 404 page only if the request accepts HTML. Now a request accepts HTML only if its `Accept` header is missing or empty, or has `text/html`, `text/*`, or `*/*` with a q-value that is not 0. The most specific of these media ranges gives the q-value. Before, almost all requests got the HTML page, for example a request with `Accept: application/json`, `Accept: image/*`, or `Accept: text/html;q=0`. Now `serveRequest()` returns `null` for such a request, and your app makes the response.
- README: the Fastly Object Storage example uses the region `us-east-1` and the endpoint `https://us-east-1.object.fastlystorage.app`. The example used `us-east`, which is a legacy region: you cannot make a new bucket in it in the Fastly control panel. The README also links to the list of regions and endpoints.
- README: the custom app example handles its route before `serveRequest()`, and the text says when `serveRequest()` returns `null`. Before, the example handled `/api/hello` after `serveRequest()`, so a request for it got the 404 page when a 404 page was set.

## [8.0.1] - 2026-11-04

### Changed

- `publish-content` now logs a line for each file and each upload only with `--verbose`. Without it, the command logs the progress after each 1,000 files or uploads.
- The npm package includes the full documentation as `DOCUMENTATION.md`, with the CLI reference for that version. The README on npm stays short, and links to it.
- The README and the scaffolder's closing message tell you to set `FASTLY_API_TOKEN` for `fastly:publish`, and for `s3:publish` after the deploy. The CLI does not read the token of the Fastly CLI profile.
- `PublisherServer`: a request for a collection other than the default collection that is not published or that expired gets a plain-text 404 that names the collection. The response cache does not store this response. In 8.0.0, a collection that was not published got a 500 "Settings not found", and an expired collection was passed to the app's own handler (`serveRequest()` returned `null`).

### Fixed

- Scaffolder: if the file of `--spa` or `--not-found-page` does not exist or is not under `--root-dir`, the scaffolder stops with an error. It no longer shows a warning and makes an app without the page. The examples in `--help` are now paths from the current directory, such as `./public/404.html`.
- `publish-content` and `collections delete`: a purge of `staging` for a service with no staged version showed "Failed purging (staging)". The API gives `404` in this case, because there is nothing to purge. Now the command shows a message that the service has no staged version or that the service ID is not correct, and no warning. The API gives the same `404` for both causes.
- A failed purge, and other failed calls to the Fastly API, now show the error that the API gives, for example `404 Record not found: Cannot find service`. Before, the warning of a failed purge did not show the reason.
- README: the custom app example compares `url.pathname === '/api/hello'`. Before, it used `request.url.endsWith('/api/hello')`, which also matched other URLs, such as `/other/api/hello`, and did not match `/api/hello` with a query string.

## [8.0.0] - 2026-10-27

### Breaking

- Fastly API token
   - The CLI no longer falls back to `fastly profile token`. Pass the token with `--fastly-api-token` or the `FASTLY_API_TOKEN` environment variable.
   - Remove the `@fastly/cli` dependency, which was used only for that fallback. A scaffolded app continues to have `@fastly/cli` as its own dependency.

- Imports of files in `build/` are not supported. Import the named exports of `@fastly/compute-js-static-publish`.

### Added

- S3-compatible storage (BETA)
   - Add support for S3-compatible storage, such as Fastly Object Storage. Items are stored with the same keys as in the KV Store, and the asset metadata is stored in the S3 object metadata.
   - `static-publish.rc.js`: add the `s3` storage mode configuration.
   - The server reads the S3 credentials from the Secret Store that has the resource link name `S3_CREDENTIALS` on the service. The Secret Store can have a different name. To change the resource link name or the key names, call `setSecretStoreForS3Credentials()`, `setSecretStoreKeyForS3AccessKeyId()`, or `setSecretStoreKeyForS3SecretAccessKey()`. To get the credentials in a different way, call `setS3CredentialsBuilder()`.
   - The scaffolder adds the credentials to the `[local_server]` and `[setup]` sections of `fastly.toml`. When the first deploy creates a new service, the Fastly CLI creates the Secret Store, links it to the service, and prompts you for the credentials. The instructions shown at the end of scaffolding also tell you how to set up an existing service.
   - The server signs requests with `@smithy/signature-v4`, and does not use the AWS SDK. The AWS SDK parses XML with `DOMParser`, which Fastly Compute does not have. Without the SDK, the Wasm binary is also much smaller.
   - `--local` is for KV Store mode only. In S3 mode, the commands stop with an error before they connect to storage. There is no local simulation of S3 storage.
   - Storage is factored out to `StorageProvider`, and S3 is implemented with this architecture.

- Collections can declare the features that the server must support. A later version adds a feature to the index metadata (`requires`) only if the content that it publishes uses that feature. `PublisherServer` does not serve a collection that requires a feature that it does not support, and it logs the reason. Without this check, an older server would serve such a collection incorrectly. Build and deploy your app again to serve it. `collections list` shows the features that a collection requires. This version does not add features to `requires`.
   - `collections promote` and `collections update-expiration` keep the fields of the index metadata that they do not know.

- `publish-content`
   - After publishing, purge the surrogate key `<publishId>-<collectionName>` (a soft purge), in KV Store and S3 modes (not with `--local`). This clears the responses that the response cache keeps (see `setResponseCache()`).
   - Add `--fastly-service-id`. The Service ID to purge comes from `--fastly-service-id`, then the `FASTLY_SERVICE_ID` environment variable, then `service_id` in `fastly.toml`. This is the same order as the Fastly CLI's `--service-id`. If there is no Service ID, the command does not purge.
   - Add `--purge-environment` to purge `production` (the default), `staging`, or both. A staging purge sends the `Fastly-Purge-Environment: staging` header.
   - A failed purge shows a warning on stderr. The command still completes, because the content is already published.
   - Add `--brotli-quality=<0-11>`. It overrides `brotliQuality` in `publish-content.config.js`.
   - Add `--s3-upload-concurrency=<1-256>`: the number of objects to upload to S3-compatible storage at the same time (default: 64).

- `collections delete`
   - After the delete, purge the surrogate key of the collection, so that the service stops serving cached responses of the deleted collection. This has the same options and rules as the purge of `publish-content`: `--fastly-service-id`, `--purge-environment`, and the API token.

- `publish-content.config.js`
   - Add `brotliQuality` (0 to 11, default 11). A lower value compresses much faster, and gives slightly larger files.

- `PublisherServer`
   - Add `setServerTimingRequestHeader()`. When set, a request that has this header gets a `Server-Timing` response header with the time spent reading the settings, the index, and the file. Off by default.
   - Add `beginRequest()`. `serveRequest()` calls it. Call it yourself before `getMatchingAsset()` if you call `getMatchingAsset()` and `serveAsset()` directly.
   - Add `setResponseCache()`. When set, whole responses are cached with the Core Cache API, keyed by publish ID, collection, path, and the client's `Accept-Encoding`. A cache hit does not read the settings, the index, or the file. Paths that are not found are cached, too. A response is read completely, and is cached only if its body has the size in the file's metadata. A response that is larger than `maxBodySize` (default 8 MiB) is served from storage and not cached, so a large file is not held in memory. Entries have the surrogate key `<publishId>-<collectionName>`, which `publish-content` purges. Off by default.
   - Add `serveCached()`, to use the response cache with `getMatchingAsset()` and `serveAsset()`. `serveRequest()` uses it automatically.
   - `Server-Timing` has a `cache` entry when the response cache is on: `hit` (with the age of the cached response), `miss`, or `bypass`.

### Changed

- `publish-content.config.js`
   - `kvStoreAssetInclusionTest` renamed to `assetInclusionTest`. Previous name deprecated.

- `publish-content`
   - Lists the files in storage one time before the scan, in 16 parts at the same time. The KV Store listing uses strong consistency. The command does not compress, hash, or upload a file that is already in storage. Before, it examined each file in storage with a separate request, one file at a time.
   - Uploads a compressed variant only if it is smaller than the original. Before, it uploaded each variant, and only the index left out the variants that were not smaller.
   - Uploads KV Store entries in batches (the KV Store batch API). Entries that are larger than 8 MiB use one request each. If some entries of a batch fail, the command retries these entries. The log shows the keys that failed. Before, it uploaded each entry with a separate request.
   - Scans at most 16 files at the same time. Before, it scanned one file at a time. If a file cannot be processed, the error message shows the file path.
   - Compresses files in parallel on the Node.js thread pool. Before, it compressed one file at a time. The CLI sets `UV_THREADPOOL_SIZE` to the number of CPU cores (4 to 16), if it is not set.

### Updated

- Scaffolded apps use `@fastly/js-compute` `^4.0.0`.
- Update `toml` to 5.0.1. This fixes security advisories in `toml` 4.1.2 and earlier ([GHSA-82x6-q7mm-w9cf](https://github.com/advisories/GHSA-82x6-q7mm-w9cf), [GHSA-v5mp-jgw5-2x6j](https://github.com/advisories/GHSA-v5mp-jgw5-2x6j)), and in `toml` 5.0.0 and earlier ([GHSA-4qx8-w7c3-pj3p](https://github.com/advisories/GHSA-4qx8-w7c3-pj3p), [GHSA-9j65-hcg3-gc64](https://github.com/advisories/GHSA-9j65-hcg3-gc64), [GHSA-9qmh-m7c6-f92p](https://github.com/advisories/GHSA-9qmh-m7c6-f92p)). Reading the Service ID also works now with a `fastly.toml` that uses dotted keys, such as `backends.origin.url = "..."`.

### Deprecated

- Scaffolding: `--public-dir` is deprecated, and a future version will remove it. The scaffolder shows a warning if you use it. This option was added for module assets, which this package no longer supports. If you do not use `--public-dir`, the public directory is the same as `--root-dir`, and nothing changes for you.

- `server.publicDirPrefix` in `publish-content.config.js` is deprecated, and a future version will remove it. `publish-content` shows a warning if it is not empty. The scaffolder no longer writes it, unless you use `--public-dir`. The server still uses it for collections that you publish with it. To stop using it, see `MIGRATING.md`.

### Fixed

- `304 Not Modified` responses now keep the `ETag`, `Vary`, `Cache-Control`, `Content-Location`, and `Expires` headers of the full response. Before, these headers were missing because of a wrong check.

- `publish-content` stops with an error if an upload fails. Before, it showed the error and then saved the index. The index then referred to files that were not in storage.

- `clean` stops with an error if it cannot read a collection index. Before, it continued and deleted the files of that collection.

- `clean` and `collections delete` exit with an error if a delete operation fails. Before, they showed "Completed".

- `PublisherServer` in a reused sandbox (if the app turns on sandbox reuse): the settings and the index of a collection stayed in memory for the life of the sandbox. Thus, after a publish, the sandbox served the old content, and it served a collection after it expired. `beginRequest()` (which `serveRequest()` calls) now clears them.
   - `setActiveCollectionName()` accepts `null`, which selects the default collection. In a reused sandbox, the active collection stays set from the previous request, so call it for each request.

- Scaffolding: if `--public-dir` was under `--root-dir`, the generated `publish-content.config.js` set `publicDirPrefix` to an empty string. Thus the server did not find the files, and it returned 404 for all requests. `publicDirPrefix` is now the path of the public directory, relative to the root directory (for example `/public`).

- `collectionSelector.fromCookie()`: the activate and reset paths now accept only a path on the same site for `redirectTo`. Any other value redirects to `/`. The activate path returns `400` for a `collection` value with characters that a cookie value cannot have, and sets no cookie. (7.0.9 has the same fix.)

- `PublisherServer` compares the body of each file with the size in the file's metadata. Storage can return a body that does not have this size for a short time, for example a KV Store entry whose metadata reached the POP before its body. Before, such a body was served as a complete `200` response, and a CDN or a cache in front of the service could keep it. Now an empty body makes `serveRequest()` and `serveAsset()` throw an error before the response starts, and any other mismatch stops the response with a stream error, so that the client sees an incomplete response. The server logs the file, the expected size, and the actual size.

## [7.0.8] - 2026-10-14

### Added

- Add content types for `.avif` and `.jxl` images

### Updated

- Update to CLI v16
- Support `@fastly/js-compute` 4. The peer dependency is now `^3.33.2 || ^4.0.0`.

### Fixed

- `.tif`/`.tiff` files were served as `image/png`, now `image/tiff`

## [7.0.7] - 2026-07-16

- Update to CLI v15

## [7.0.6] - 2026-02-13

### Updated

- Release to npmjs using updated CI workflow

## [7.0.5] - 2026-02-03

### Added

- Add application/wasm to default content types

## [7.0.4] - 2026-01-07

### Added

- Publish to GitHub packages as well
- Use NPM trusted publishing for publishing to npmjs.com

## [7.0.3] - 2025-09-29

### Fixed

- Use pathToFileURL so that import() works under ESM across platforms [#38](https://github.com/fastly/compute-js-static-publish/issues/38)

## [7.0.2] - 2025-09-16

### Fixed

- Fix script listed in readme instructions
- Handle symlinks properly in file enumeration [#41](https://github.com/fastly/compute-js-static-publish/issues/41)

## [7.0.1] - 2025-04-24

### Fixed

- Add `@latest` to examples of calling the app in scaffolding mode.

## [7.0.0] - 2025-04-24

> [!NOTE]
> Breaking release. Every project will need a re-scaffold.

### Added

- Named Collections
   - Support for named collections of assets that are managed together and can be individually previewed.
   - Expiration trio: --expires-in, --expires-at, --expires-never.
   - Collection selector utilities that can be run at the edge code to activate a collection.
   - Default collection never expires.

- git-style subcommands
   - Actions separated into subcommands, such as `clean`, `publish-content`, and `collections`.
   - Dry-run mode (--dry-run) for commands that mutates KV or disk.

- KV Store
   - Bytes of assets are stored in the Fastly KV Store.
   - Items in the KV Store are keyed by the hash of the file, keeping storage efficient and deduplicated, even across collections.
   - Metadata (file sizes, encodings, compression) for static assets is stored in KV Store Item metadata.
   - Large-object chunking: files > 20 MB are split into segments behind the scenes and reassembled at read time.
   - Upload process has been optimized - files are uploaded in parallel, and are only compressed and uploaded when necessary.
   - Automatic retry with exponential back-off when the Fastly KV API rate-limits a burst of uploads.
   - Fully supported in the local development environment during development.
   - `--local` flag for all management commands. Passing this flag makes the command operate on the local KV Store instead of the Fastly KV Store.

### Changed

- Separate config files:
   - `static-publisher.rc.js` now owns behavior that is common to the scaffolded Compute app
   - publish-time settings are in `publish-content.config.js`.

- Script names in the scaffold are now grouped by environment: `dev:publish`, `dev:start`, `fastly:publish`, `fastly:deploy`.

- Asset inclusion test renamed to `kvStoreAssetInclusionTest` and now expects a boolean return value.

### Removed / Deprecated
 
- This tool drops `wasm-inline`, and no longer inlines bytes of assets into the Wasm binary. 

- Static files metadata is no longer stored in the Wasm binary, 

- This tool drops `moduleAssets`.

## [6.3.0] - 2025-03-19

### Added

- feat: Added content type for WebP images
- Added example of adding a custom content type to README 

### Fixed

- fix: Content Type test regexes were not checking period correctly

### Updated

- Uses new webpack recommendations from webpack starter kit
- Minor updates to migration guide 

## [6.2.0] - 2024-11-27

### Added

-　Scaffolded application now uses @fastly/cli npm package to access the Fastly CLI

### Updated

- Improved README to clarify command line args syntax
- Improved README to clarify KV Store mode usage
- Improved README to clarify application generation and iteration

## [6.1.1] - 2024-10-03

### Fixed

- fix: Windows compatibility issues (JohanLi)
- fix: allow for dots in KV Store name (NeilHanlon)

## [6.1.0] - 2024-03-22

### Added

- feat: add getJson() to ContentAsset

## [6.0.0] - 2024-01-26

### Updated

- Add "static content root dir" to cleanly separate generated files

## [5.2.1] - 2023-11-14

### Updated

- Apply "Compute" branding change.

## [5.2.0] - 2023-09-19

### Changed

- Use `@fastly/js-compute@3` for dev
- Make generated project use `@fastly/js-compute@3`

## [5.1.2] - 2023-09-19

### Added

- Added support for `@fastly/js-compute` 3.0.0

## [5.1.1] - 2023-07-06

### Fixed

- Fix: Specify full path in import directives in generated files to allow use in projects with "type": "module".

## [5.1.0] - 2023-06-12

### Fixed

- Fix: Correct package.json created by init-app to reference fastly/js-compute@2 (#8)

## [5.0.2] - 2023-05-25

### Updated

- README updates

## [5.0.1] - 2023-05-19

### Fixed

- Avoid a crash caused by extra output when `fastly` CLI tool detects a newer available version.

## [5.0.0] - 2023-05-19

### Changed

- Update to js-compute@2.0.0
- BREAKING: To correspond with Fastly's finalization of the name of KV Store,
    all references have been updated to that naming. 

## [4.2.1] - 2023-05-06

### Fixed

- Fix parsing of contentTypes[] in static-publish.rc.js

## [4.2.0] - 2023-04-26

### Fixed

- Avoid a crash when the project doesn't have devDependencies in package.json.

## [4.1.0] - 2023-04-05

### Added

- Added 'bytes' and 'string' content asset types usable during testing.
- AssetManager: added `getAssetKeys` method
- ContentAsset: added `isLocal` property

### Changed

- Modified metadata to use string identifiers such as 'wasm-inline' and 'object-store'
  instead of a single "isInline" boolean value. This allows other stores to be used during
  tests.
- Compute-Js Content Assets ('wasm-inline' and 'object-store') are only included when
  `@fastly/compute-js-static-publish/build/compute-js` is imported.

### Fixed

- Fixed type of imported metadata file in clean-object-store program.

## [4.0.0] - 2023-03-23

### Added

- Cleaner separation between Content Assets and Module Assets: applications can define which files
  generate which type of asset.
- Object Store mode: Content Assets can selectively be uploaded to and served from the Object Store, allowing the Wasm binary to be much smaller.
- Defined `StoreEntry`, a common interface that can be used to stream data from content assets, regardless of whether that
  data exists inlined into the Wasm artifact or uploaded to Object Store.
- Added support for Brotli and Gzip compression. These assets are pre-compressed at publish time and uploaded alongside
  their raw counterparts, rather than using runtime compression. This feature is enabled automatically if Object Store mode
  is used, and can be selectively enabled otherwise.
- Added support for returning `304 Not Modified` status based on `If-None-Match` and `If-Modified-Since` request headers.
- A `PublisherServer` class that maps incoming requests to asset paths.
- Content and metadata available to your application.
- Load JavaScript module assets as code into your Compute JavaScript application.
- `clean-object-store` mode can be used to remove no-longer-used entries from the Object Store.
- Moved [Migration Guide](./MIGRATING.md) into its own separate file with even more information.
- Exported `getObjectStoreKeysFromMetadata()` metadata handling utility from main package. 
- Exported `getDefaultContentTypes()` and other content type utilities from main package. 
- Added preset for Vue (https://vuejs.org/).
- Added preset for Astro (https://astro.build/).

### Changed

- Webpack is no longer required as a dependency, and is disabled by default. If you wish to use Webpack, you can enable
  it through the `--webpack` command line option during project scaffolding.
- No longer uses Expressly to route requests. `index.js` has been simplified using the `PublisherServer` class instead.
- Separated `--root-dir` and `--public-dir`. The public directory is now a `PublisherServer` configuration that represents
  the subset of the published files that map to the web root. This effectively adds the ability to include files in the
  publishing that aren't accessible from the web (at least through `PublisherServer`).
- `static-publish.rc.js` cleaned up:
  - Items related to including/excluding files reorganized;
  - `PublisherServer`-specific settings moved to `server` key.
- Moved default content types into the main package.
- Updated to TypeScript 5 

## [3.6.0] - 2023-02-28

### Added

- Made testing against default content types easier
- Exported types for default-content-types.cjs

  It's now possible to do something like this: 
  ```typescript
  import { defaultContentTypes, testFileContentType } from "@fastly/compute-js-static-publish/resources/default-content-types";
  const testResult = testFileContentType(defaultContentTypes, '/path/to/file.json');
  testResult.binary // false 
  testResult.type // application/json 
  ```

## [3.5.0] - 2023-02-24

### Fixed

- Update generated package.json and fastly.toml to recommended setup
- Updated documentation on migration

## [3.4.0] - 2023-02-16

### Fixed

- SPA and 404 files were being left out
- Corrected typing of loadModule function

## [3.3.0] - 2023-02-16

### Added

- Make assets map available on the StaticAssets object.
- In addition to exporting module assets as [static `import` statements](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Statements/import),
    they can alternatively be exported as [`import()` calls](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/import).
    At the current time, this feature requires a bundler that supports the `import()` function, such as [Webpack](https://webpack.js.org). 

## [3.2.1] - 2023-01-30

### Added

- Export additional TypeScript types: AssetBase, StringAsset, and Binary Asset

## [3.2.0] - 2023-01-13

### Fixed

- Added `type` field that had been missing from asset entry
- Content for binary files is now typed as `Uint8Array` rather than `ArrayBuffer`

## [3.1.0] - 2023-01-11

### Added

- Generate statics.d.ts alongside static.js helpful for TypeScript
- Export Config type to describe shape of static-publish.rc.js
- Generated static files have descriptive notice

## [3.0.1] - 2022-12-23

### Fixed

- Updated generated app to @fastly/compute-js-static-publish@3.0.1

## [3.0.0] - 2022-12-23

### Changed

- Updated to @fastly/js-compute@1.0.1
- Updated generated app to @fastly/js-compute@1.0.1
- Updated generated app to @fastly/express@1.0.0-beta.2
- Improve mechanism of serving static files by copying them into the static content dir and using `includeBytes()`, rather than using asset modules

### Fixed

- Enable minimize in `webpack.config.js`

## [2.4.2] - 2022-12-21

### Changed

- auto-index now also applies to request paths that do not have a trailing slash 

## [2.4.1] - 2022-12-02

### Fixed

- Added missing devDependency to `@fastly/compute-js-static-publish`

## [2.4.0] - 2022-12-02

### Changed

- Updated to js-compute@0.5.12
- Updated generated app to js-compute@0.5.12
- Updated generated app's webpack and webpack-cli versions
- Use atob() and removed dependency on Buffer

[unreleased]: https://github.com/fastly/compute-js-static-publish/compare/v8.1.1...HEAD
[8.1.1]: https://github.com/fastly/compute-js-static-publish/compare/v8.1.0...v8.1.1
[8.1.0]: https://github.com/fastly/compute-js-static-publish/compare/v8.0.3...v8.1.0
[8.0.3]: https://github.com/fastly/compute-js-static-publish/compare/v8.0.2...v8.0.3
[8.0.2]: https://github.com/fastly/compute-js-static-publish/compare/v8.0.1...v8.0.2
[8.0.1]: https://github.com/fastly/compute-js-static-publish/compare/v8.0.0...v8.0.1
[8.0.0]: https://github.com/fastly/compute-js-static-publish/compare/v7.0.8...v8.0.0
[7.0.8]: https://github.com/fastly/compute-js-static-publish/compare/v7.0.7...v7.0.8
[7.0.7]: https://github.com/fastly/compute-js-static-publish/compare/v7.0.6...v7.0.7
[7.0.6]: https://github.com/fastly/compute-js-static-publish/compare/v7.0.5...v7.0.6
[7.0.5]: https://github.com/fastly/compute-js-static-publish/compare/v7.0.4...v7.0.5
[7.0.4]: https://github.com/fastly/compute-js-static-publish/compare/v7.0.3...v7.0.4
[7.0.3]: https://github.com/fastly/compute-js-static-publish/compare/v7.0.2...v7.0.3
[7.0.2]: https://github.com/fastly/compute-js-static-publish/compare/v7.0.1...v7.0.2
[7.0.1]: https://github.com/fastly/compute-js-static-publish/compare/v7.0.0...v7.0.1
[7.0.0]: https://github.com/fastly/compute-js-static-publish/compare/v6.3.0...v7.0.0
[6.3.0]: https://github.com/fastly/compute-js-static-publish/compare/v6.2.0...v6.3.0
[6.2.0]: https://github.com/fastly/compute-js-static-publish/compare/v6.1.1...v6.2.0
[6.1.1]: https://github.com/fastly/compute-js-static-publish/compare/v6.1.0...v6.1.1
[6.1.0]: https://github.com/fastly/compute-js-static-publish/compare/v6.0.0...v6.1.0
[6.0.0]: https://github.com/fastly/compute-js-static-publish/compare/v5.2.1...v6.0.0
[5.2.1]: https://github.com/fastly/compute-js-static-publish/compare/v5.2.0...v5.2.1
[5.2.0]: https://github.com/fastly/compute-js-static-publish/compare/v5.1.2...v5.2.0
[5.1.2]: https://github.com/fastly/compute-js-static-publish/compare/v5.1.1...v5.1.2
[5.1.1]: https://github.com/fastly/compute-js-static-publish/compare/v5.1.0...v5.1.1
[5.1.0]: https://github.com/fastly/compute-js-static-publish/compare/v5.0.2...v5.1.0
[5.0.2]: https://github.com/fastly/compute-js-static-publish/compare/v5.0.1...v5.0.2
[5.0.1]: https://github.com/fastly/compute-js-static-publish/compare/v5.0.0...v5.0.1
[5.0.0]: https://github.com/fastly/compute-js-static-publish/compare/v4.2.1...v5.0.0
[4.2.1]: https://github.com/fastly/compute-js-static-publish/compare/v4.2.0...v4.2.1
[4.2.0]: https://github.com/fastly/compute-js-static-publish/compare/v4.1.0...v4.2.0
[4.1.0]: https://github.com/fastly/compute-js-static-publish/compare/v4.0.0...v4.1.0
[4.0.0]: https://github.com/fastly/compute-js-static-publish/compare/v3.6.0...v4.0.0
[3.6.0]: https://github.com/fastly/compute-js-static-publish/compare/v3.5.0...v3.6.0
[3.5.0]: https://github.com/fastly/compute-js-static-publish/compare/v3.4.0...v3.5.0
[3.4.0]: https://github.com/fastly/compute-js-static-publish/compare/v3.3.0...v3.4.0
[3.3.0]: https://github.com/fastly/compute-js-static-publish/compare/v3.2.1...v3.3.0
[3.2.1]: https://github.com/fastly/compute-js-static-publish/compare/v3.2.0...v3.2.1
[3.2.0]: https://github.com/fastly/compute-js-static-publish/compare/v3.1.0...v3.2.0
[3.1.0]: https://github.com/fastly/compute-js-static-publish/compare/v3.0.1...v3.1.0
[3.0.1]: https://github.com/fastly/compute-js-static-publish/compare/v3.0.0...v3.0.1
[3.0.0]: https://github.com/fastly/compute-js-static-publish/compare/v2.4.2...v3.0.0
[2.4.2]: https://github.com/fastly/compute-js-static-publish/compare/v2.4.1...v2.4.2
[2.4.1]: https://github.com/fastly/compute-js-static-publish/compare/v2.4.0...v2.4.1
[2.4.0]: https://github.com/fastly/compute-js-static-publish/releases/tag/v2.4.0
