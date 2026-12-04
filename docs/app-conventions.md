# App conventions

Rules every app on `@zeyolabs/*` (SvelteKit 3 on Cloudflare Workers, D1, Drizzle) follows. An app's
own `CLAUDE.md` holds only what is specific to it.

## Tooling

- pnpm 11, Node 24. Dependency versions live **once** in the `catalog:` block of `pnpm-workspace.yaml`,
  exact-pinned; reference them as `"catalog:"`.
- Tabs, single quotes, 100 columns (Prettier). LF line endings (`.gitattributes`).
- `pnpm check` is prettier, eslint, svelte-check and tests. Run it before opening a PR.

## Data

- Money is integer pence. Timestamps are epoch milliseconds (UTC) in D1.
- Never write `delete` or `update` without `where` (enforced by `eslint-plugin-drizzle`).
- Migrations: edit the schema, run `db:generate`, apply locally with `db:migrate:local`, commit the
  generated folder. Never run remote migrations by hand.

## Env, bindings and secrets

- Bindings are ambient: `hooks.server.ts` wraps each request in `runWithContext`, so server code never
  threads `platform.env` or imports `event.platform`.
- Shared core defines what it reads once, in `core/env.ts`:
  `export const coreEnv = EnvStore.define({ secrets: [...], vars: [...], bindings: { DB: binding<D1Database>() } })`.
- Each SvelteKit app has one `src/env.ts`, imported as `#env` (`"#env": "./src/env.ts"` in `imports`):
  `export const variables = defineEnvVars({ ... })` for SvelteKit, and
  `export const env = coreEnv.extend({ ... })` (or `= coreEnv`) for the app's own secrets and bindings.
  The hooks import `#env`, so `resolve()` sees every secret name; a Worker imports its core env.
- Which one:
  - Secrets Store secrets and bindings: always `EnvStore.define` (`env.AUTH_SECRET`, `env.DB`).
  - Plain vars read by core or a Worker: `EnvStore.define` `vars`, since `$app/env` is SvelteKit-only.
  - Plain vars read only by the app: `defineEnvVars`, read from `$app/env/private` or `/public`.
- Read `env.*` inside handlers, not at module load: secrets resolve on the first request.
- Secrets never go in the repo: `.env` locally, the Secrets Store in production.

## SvelteKit 3

- Config lives in each app's `vite.config.ts` through `AppVite.config` (no `svelte.config.js`).
- Fonts are self-hosted and chosen by each project: import them in CSS (e.g. `@fontsource`) and set
  `--font-sans`, `--font-mono` and `--font-heading`. The CSP allows fonts only from the app's own
  origin.
- App imports use `#lib/...` with the file extension; use `$app/env`, not `$app/environment`.
- `resolve('shop')` takes no leading slash for plain paths.
- Server actions are remote functions (`Remote.Form/Query/Cmd` from `@zeyolabs/kit/server/remote-functions`),
  used as described in `sveltekit-remote.md`. Public forms are rate limited and gated with Turnstile
  inside a manager.
- Svelte 5 runes only. UI used by more than one page belongs in `@zeyolabs/ui`, not copy-pasted.

## Changing a shared package

App-specific code never goes in `@zeyolabs/*`: the brand lives in `packages/brand`, site config and
wording in `packages/core` and the apps. To change a package, edit it in its repo and merge: a merge
to `main` publishes to npm (a docs-only change does not; run the Publish workflow). Then bump the
version in the app's catalog.

## Auth

Each app owns its sign-in code and tables and follows the rules in [auth.md](auth.md), running the
conformance tests from `@zeyolabs/kit/auth/conformance/*` against its own code.
