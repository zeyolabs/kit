# @zeyolabs/kit

Shared server toolkit for SvelteKit 3 on Cloudflare Workers: remote-function wrappers
(`Remote.Query/Cmd/Form`), errors and results, the per-request Cloudflare context
(`runWithContext`, `workersEnv`), email (binding or SMTP), rate limiting, Turnstile, logging
and monitoring, storage clients, utils, and the shared ESLint config.

Published as source (TypeScript, no build step): the consuming SvelteKit app compiles it.

## Install

```
pnpm add -E @zeyolabs/kit
```

Peer dependencies: `@sveltejs/kit` 3, `drizzle-orm`, `zod`, `@sentry/sveltekit`; `eslint`,
`vitest`, `@electric-sql/pglite` and `@cloudflare/workers-types` only for the parts that use them.

## Versions

A release is a tag. Pushing `vYYYY.M.N` on a commit that is on `main` publishes that version
(`.github/workflows/publish.yaml`); merging to `main` publishes nothing, so dependency bumps and
docs don't make releases. Versions are `YYYY.M.N` in London time: `N` counts that month's releases
and resets each month (`2026.11.7`, `2026.11.8`, then `2026.12.0`). `package.json`'s version in the
repo is not updated. To release the current `main`:

```sh
git fetch --tags origin
month=$(TZ=Europe/London date +%Y.%-m)
last=$(git tag --list "v$month.*" | sed 's/.*\.//' | sort -n | tail -1)
tag="v$month.$(( ${last:--1} + 1 ))"
git tag "$tag" origin/main && git push origin "$tag"
```

Publishing uses npm trusted publishing: the package's npmjs.com settings trust this repo's
`publish.yaml`, so no npm token is stored anywhere.

## Auth (`@zeyolabs/kit/auth/*`)

Kit does not ship a sign-in system. Each app writes its own sessions, codes and passkeys against the
rules in [docs/auth.md](docs/auth.md). Kit has the pieces that are the same everywhere: `Codes` and
`Tokens`, `Crypto` (`utils/crypto`), `Permissions` (`server/permissions`, used by the manager gate),
and the conformance tests in `auth/conformance/*` that an app runs against its own code.

## Email clients

`IMailClient` (`deliver` throws, `send` logs and returns `false`) is implemented on `BaseMailClient`
(`email/base`) by `SESMailClient` (`email/ses`, the Amazon SES v2 API, any recipient;
`new SESMailClient({ accessKeyId, region, secretAccessKey })` takes an IAM key allowed `ses:SendEmail` and `ses:SendBulkEmail`). `sendBulk` sends
one message to up to 50 recipients, each their own copy, and throws `SesRetryableError` when SES
throttles. `DevMailClient` prints instead of sending and `FakeMailClient` records messages for tests;
both work in place of `SESMailClient`.

## App hooks and Sentry

Declare `SENTRY_DSN` in the app's `src/env.ts` (`{ public: true, static: true }`, value in
`wrangler.jsonc` `vars`), then:

```ts
// hooks.client.ts
import { Sentry } from '@zeyolabs/kit/monitoring/sentry-client';
export const handleError = Sentry.clientHandleError({ service: 'web' }); // service: optional, for a project several apps share

// hooks.server.ts
import { Sentry } from '@zeyolabs/kit/monitoring/sentry-server';
export const handle = sequence(Sentry.serverHandle({ service: 'web' }), /* app hooks */, AppHooks.securityHeaders({ private: true }));
export const handleError = Sentry.serverHandleError();

// a plain Worker (DSN from its `SENTRY_DSN` var)
import { Sentry } from '@zeyolabs/kit/monitoring/sentry-worker';
export default Sentry.worker({ service: 'mcp' }, handler); // also Sentry.durableObject(), Sentry.capture()
```

Nothing is sent from dev or loopback hosts, and no personal data is collected. The environment is
the build's Vite mode (`production`, or `staging` for `--mode staging`) and the release is the git
SHA the Sentry build plugin injects. In the browser it doesn't report errors from a tab left open
across a deploy (including failed loads of chunks, stylesheets and routes that no longer exist): the
check for a newer version shows `@zeyolabs/ui`'s `UpdateOverlay` instead (once in the root layout,
`<UpdateOverlay />`). `Sentry.serverHandleError()` and `Sentry.clientHandleError()` report only
unexpected errors. `AppHooks` (`@zeyolabs/kit/server/hooks`) sets security headers (a `private` app is also
never cached or indexed). `SentryConfig` (`@zeyolabs/kit/monitoring/sentry`) is the options builder
underneath, for setups these don't cover.

`AppHooks.cachePublicPages(rules)` keeps anonymous public pages in the data centre's cache for a rule's
`seconds`. Cloudflare's cache is per data centre, so a rule with `shared: <seconds>` also keeps the page
in a KV namespace bound as `PAGE_CACHE` (through `PageCacheClient`, `@zeyolabs/kit/cloudflare/page-cache`, which uses `KvClient`) (`kv_namespaces` in `wrangler.jsonc`, in each env), so
every data centre shares one render. Each render is one KV write and Workers Free allows 1,000 a day,
so keep `shared` to a few pages, for minutes.

## Developing against an app

`pnpm link ../kit` in the app while working on both; publish, then pin the new version.

## Checks

`pnpm check`: prettier, eslint, `tsc` (source, not tests), vitest.
