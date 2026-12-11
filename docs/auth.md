# Auth

Every app writes its own sign-in code and tables, shaped to its domain. What is shared is the rules
below, the helpers (`Crypto`, `Codes`, `Tokens`), and the conformance tests an app runs against its
own code. Kit does not ship a configurable auth system for apps to switch on.

## Principles

1. **Hash everything at rest.** Session and challenge secrets are random 256-bit values stored as
   sha256. A short code (6 characters, 30 bits) is stored as an HMAC under a server-side key, bound
   to its row id, never as a bare hash.
2. **Codes are cookie-bound.** An emailed code works only in the browser that asked for it, which holds
   `{id}.{secret}`.
3. **Guesses are capped per code.** Wrong tries are counted in the database, atomically, so the cap
   holds however the requests are spread. At the cap the code is deleted. Request rate limits sit on
   top.
4. **Single use.** A used code is deleted in the same step that checks it.
5. **No account enumeration.** An unknown or disallowed email gets the same answer and a decoy
   cookie, and no email.
6. **Constant-time comparison** for every secret and hash.
7. **Sessions.** A server-stored hash of a random secret, sliding expiry written only past a
   threshold, a hard maximum age, a `__Host-` cookie that is HttpOnly, Secure, host-only and SameSite
   Lax.
8. **Recent re-verification** (15 minutes) before sensitive actions: changing email, adding a
   passkey, signing out everywhere. A past-window action answers a 403 with `REAUTH_REQUIRED_MESSAGE`; the client
   spots it with `Reauth.isRequired` (`auth/reauth`), asks the user to confirm, and retries.
9. **Passkeys use a vetted WebAuthn library.** Challenges are single-use and short-lived, the
   relying-party id is fixed, origin and user verification are checked, the sign counter is stored,
   and the COSE algorithm id is kept with each credential.
10. **Email change** sends the code to the new address, bound to the signed-in user, and notifies the
    old one.
11. **Revocation.** Users can list their sessions, end one, or end all. Removing access or changing
    email ends them.
12. **Authorisation is read from the database on every request**, so a role change applies at once.
13. **Crypto only through WebCrypto or vetted libraries.** No custom algorithms.
14. **A code that could not be emailed is deleted**, so no live code goes unsent.
15. **Bot protection** (Turnstile) on the form that requests a code.

## Tables

Use these names in every app, so any app's auth reads the same. Auth tables carry the `auth_` prefix. Columns an app does not need can be
left out; ids may be integers or text.

| Table           | Holds                 | Columns that matter                                                                                                                                        |
| --------------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`         | who can sign in       | `id`, `email` (lower-cased, unique), `name`                                                                                                                |
| `auth_sessions` | signed-in browsers    | `id`, `user_id`, `secret_hash`, `expires_at`, `created_at`, `reauthenticated_at`, `ip_address`, `user_agent`                                               |
| `auth_codes`    | pending emailed codes | `id`, `email`, `code_hash`, `secret_hash`, `attempts`, `expires_at`, `created_at`, `purpose` (`sign-in`, `reauth`, `change-email`), `user_id`, `new_email` |
| `auth_passkeys` | WebAuthn credentials  | `id` (credential id), `user_id`, `name`, `public_key`, `algorithm`, `sign_count`, `transports`, `created_at`, `last_used_at`                               |

An app with its own profile table keeps it under its own name and either uses it as `users` or links
to it by a column on that table.

## Helpers

- `@zeyolabs/kit/utils/crypto`: `Crypto` (random secrets, sha256, HMAC-SHA256, constant-time compare).
- `@zeyolabs/kit/auth/codes`: `Codes` (the 6-character alphabet, generating and normalising codes, the
  HMAC digest, TTL, attempt and live-code limits).
- `@zeyolabs/kit/auth/tokens`: `Tokens` (the `{id}.{secret}` cookie value).

## Conformance tests

An app runs the shared suite against its own code, so a principle that is only written down cannot
drift. Today it covers the emailed codes (principles 1 to 4); sessions and passkeys follow.

```ts
import { authCodeConformance } from '@zeyolabs/kit/auth/conformance/codes';

authCodeConformance('skma', {
	attempts: 5,
	issue: (email, binding) => issueCode(email, binding),
	maxLive: 3,
	reset: async () => ({ other, user }),
	stored: async () => JSON.stringify(await db.select().from(authCodes)),
	ttlMs: 10 * 60 * 1000,
	verify: (cookie, input, binding) => verifyCode(cookie, input, binding),
});
```

The adapter maps the suite onto the app's own tables and functions. The suite never reads the
app's schema. It needs `vitest` in the app.
