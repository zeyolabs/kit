# @zeyolabs/kit

Shared server toolkit for SvelteKit 3 on Cloudflare Workers: remote-function wrappers
(`Remote.Query/Cmd/Form`), errors and results, the per-request Cloudflare context
(`runWithContext`, `workersEnv`), passwordless auth, email (binding or SMTP), rate limiting, Turnstile, logging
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

Apps follow the rules in [docs/auth.md](docs/auth.md) and run `auth/conformance/*` against their own
auth code. The module below is being retired as each app moves to its own.

Everything in `auth/` is one of the four layers (see `CLAUDE.md`):

- **Services** (take the db, build with `new X(db)`, never send mail or read global config):
  `SessionService` (`sessions/session-service`), `EmailCodeService` (`email-codes`, also takes the
  `codeSecret`), `PasskeyService` (`sessions/passkey-service`), `UserService` (`users`) and
  `AccountService` (`accounts/accounts`: accounts, members, policies and invites).
- **Clients:** `IMailClient` (`@zeyolabs/kit/email/*`), `TurnstileClient` (`@zeyolabs/kit/cloudflare/turnstile`); `StreamClient` (`@zeyolabs/kit/cloudflare/stream`, signed Cloudflare Stream player URLs); `PasskeyClient` in the browser.
- **Managers:** `SignInManager` (`sign-in-manager`) runs the sign-in flows: the bot check, the
  allowlist, issuing and emailing a code (dropping it if the email fails), signing in with a code or
  a passkey, `authenticate` for a session cookie, and a user's sessions and passkeys. It is built
  with `new SignInManager(deps)` and reads no global config, so a plain Worker can use it; an
  app's edges build `deps` with `AuthDeps.fromConfig()`.
- **Edges:** `AuthEndpoints` (`endpoints`) handles one `/auth/*` request: form and JSON parsing,
  cookies and redirects, calling the manager. `routes` is its dispatch table, `loads` has the
  login, passkey and invite page loads, and `AuthHandle` / `AccountHandle` are the hooks.
- **Libraries** (static functions): `Passkeys` (the WebAuthn checks), `Codes`, `Tokens`,
  `SessionPolicy` (lifetimes, freshness, cookie attributes), `Allowlist`, `Permissions`,
  `AuthEmails`, `Login`, `AuthDeps` and `Auth.configure` for the config.

Passwordless sign-in: an emailed 6-character code or a passkey. No passwords, no links. Sessions are
`<id>.<secret>` cookies (sha256 at rest, 30 days, sliding). A code works only in the browser that
asked for it (a cookie), once, for 10 minutes; it is HMAC'd with `codeSecret`, 5 wrong tries lock it,
and an email that may not sign in gets the same answer and no mail. Passkeys are verified
server-side (ES256/RS256, user verification required).

1. Tables: add `node_modules/@zeyolabs/kit/auth/schema.ts` to the app's drizzle-kit `schema` and
   generate a migration (`users`, `sessions`, `auth_codes`, `passkeys`).
2. Config (`Auth.configure`), once at module scope (e.g. next to `EnvStore.configure(Secrets)`):
   ```ts
   Auth.configure({
   	appName: 'My app',
   	codeSecret: () => envStore().secret('AUTH_CODE_SECRET'),
   	db: () => getDb(),
   	email: () =>
   		dev
   			? new DevMailClient()
   			: new SESMailClient({
   					accessKeyId: envStore().string('AWS_ACCESS_KEY_ID'),
   					region: envStore().string('AWS_REGION'),
   					secretAccessKey: envStore().secret('AWS_SECRET_ACCESS_KEY'),
   				}),
   	emailBrand: brand,
   	isAllowed: (email) => Allowlist.includes(email, env().ALLOWED_EMAILS),
   });
   ```
3. Hook, after the context handle: `AuthHandle.create({ access })` (pass `access` to also require
   a matching Cloudflare Access JWT). Type `App.Locals` as `interface Locals extends AuthLocals`.
4. Routes: `src/routes/auth/[...path]/+server.ts` is
   `export { POST } from '@zeyolabs/kit/auth/routes';`, and the login page's `+page.server.ts` is
   `export const load = AuthLoads.login;` (from `@zeyolabs/kit/auth/loads`).
5. The login page (the app's own markup) posts `email` to `/auth/code`, then (`AuthLoads.login`
   returns `codeSent` once `?code=1` is set) shows a code field that posts `code` to `/auth/code/verify`;
   a wrong code returns to it with `?error=code_invalid`. Its passkey button calls
   `PasskeyClient.signIn()` from `@zeyolabs/kit/auth/sessions/passkeys/client`. A settings page uses
   `AuthLoads.passkeys` and `PasskeyClient.add(name)`, and posts `id` to `/auth/passkey/delete`.

**Upgrading from the magic link:** sign-in by emailed link is gone. Add `codeSecret` to `Auth.configure`,
generate and apply a migration that adds `auth_codes` and drops `auth_tokens`, point the login form at
`/auth/code` and `/auth/code/verify` (see step 5), and remove the `?token=` handling; `/auth/email` and
`/auth/verify` no longer exist. Invite links are unchanged.

A flow that grants its own credential (an OAuth consent page) calls `confirmCode(cookie, code, accessEmail)`
instead of `signInWithCode`: it uses the code up and returns the user without starting a session.

### Sessions and confirming it's them

`SignInManager` lists a user's live sessions with where they started (`listSessions`: address, user
agent, last used), ends one or all the others (`endUserSession`, `endOtherSessions`), and tracks
when a session last proved who it is: `session.reauthenticatedAt` is set at sign-in and by
`markReauthenticated`, and `SessionPolicy.isFresh(session)` is true for `REAUTH_WINDOW_MS` (15
minutes) after. Adding a passkey needs a fresh session.

To confirm it's them (or to move to a new address) with a code, an app calls
`requestUserCode({ email, purpose: 'reauth' | 'change-email', newEmail?, userId })`, stores the
returned `cookie` under its own name, and passes the typed code, the cookie, the same `purpose` and
`userId` to `verifyUserCode`. A code only works for the purpose and user it was issued for, and never as
a sign-in code. On success, call `markReauthenticated`, or (for `change-email`) update the user's
address once the account still has `email`.

### Accounts and policies

Accounts own resources; users reach them through a membership. Resource tables carry
`account_id`, never `user_id`. Tables: `accounts`, `account_members`, `account_policies`,
`account_invites` (same `schema.ts`).

- **Policies.** Every member has one. Built in: `owner` (everything, can't be edited), `admin`
  (all but `policies.manage`), `member` (the app's `memberPermissions`). An account can add its own
  from permission keys (`resource.action`, or `resource.*`); the app lists its keys in
  `Auth.configure({ accounts: { permissions, memberPermissions } })`. Only owners confer ownership,
  and an account always keeps at least one owner.
- **Which account.** `AccountHandle.create({ slug: AccountHandle.slugFromRoute('account') })` after the auth handle
  sets `locals.account` and `locals.membership` (404 for non-members). Remote functions call
  `AccountHandle.requirePermission(event, 'projects.edit')`, or `Permissions.can(membership, key)`.
- **Invite only.** `isAllowed: (email) => new AccountService(db, catalogue).hasAccess(email)`; invites are emailed links
  to the app's `/invite` page (`AuthLoads.invite`), accepted by posting to `/auth/invite/accept`.
  For the usual admin setup pass `owners: { account: { name, slug }, emails: () => env().ALLOWED_EMAILS }`
  instead: those emails may always sign in and become owners of the account (created on first use, via
  `AccountService.ensureOwner`), and members and invitees may sign in too; `isAllowed` then becomes optional.
  `onSignIn` still runs after it. Removing an email from the list does not revoke someone who has
  already signed in: remove them from the account's members too.
- **Management.** `@zeyolabs/kit/auth/accounts/accounts.remote` has the queries and commands a members page
  needs (members, invites, policies), each checking the caller's permissions.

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

## Developing against an app

`pnpm link ../kit` in the app while working on both; publish, then pin the new version.

## Checks

`pnpm check`: prettier, eslint, `tsc` (source, not tests), vitest.
