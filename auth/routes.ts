import type { RequestEvent, RequestHandler } from '@sveltejs/kit';

import { AuthEndpoints } from './endpoints';

// The auth endpoints, mounted by the app with one file:
//   src/routes/auth/[...path]/+server.ts:  export { POST } from '@zeyolabs/kit/auth/routes';
//
//   POST /auth/code                   form {email, next}  -> emails a code, 303 login?code=1
//   POST /auth/code/verify            form {code, next}   -> uses the code, signs in, 303 next
//   POST /auth/logout                 form                -> 303 login
//   POST /auth/passkey/login-options  json                -> request options
//   POST /auth/passkey/login          json {credential, next} -> signs in, {redirect}
//   POST /auth/passkey/register-options json              -> creation options (fresh session)
//   POST /auth/passkey/register       json {credential, name} -> {ok}
//   POST /auth/passkey/delete         form {id, next}     -> 303 next
//   POST /auth/invite/accept          form {token}        -> joins the account, 303 its home

const handlers: Record<string, (endpoints: AuthEndpoints) => Promise<Response> | Response> = {
	code: (e) => e.codeRequest(),
	'code/verify': (e) => e.codeVerify(),
	'invite/accept': (e) => e.acceptInvite(),
	logout: (e) => e.logout(),
	'passkey/delete': (e) => e.passkeyDelete(),
	'passkey/login': (e) => e.passkeyLogin(),
	'passkey/login-options': (e) => e.passkeyLoginOptions(),
	'passkey/register': (e) => e.passkeyRegister(),
	'passkey/register-options': (e) => e.passkeyRegisterOptions(),
};

export const POST: RequestHandler = async (event: RequestEvent) => {
	// SvelteKit's CSRF check only covers form posts; the JSON endpoints need the same guard.
	if (event.request.headers.get('origin') !== event.url.origin) {
		return new Response('Cross-site request refused', { status: 403 });
	}
	const handler = handlers[event.params.path ?? ''];
	if (!handler) return new Response('Not found', { status: 404 });
	return handler(new AuthEndpoints(event));
};
