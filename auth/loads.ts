import type { RequestEvent } from '@sveltejs/kit';

import { redirect } from '@sveltejs/kit';

import { AccountService } from './accounts/accounts';
import { Auth } from './config';
import { AuthDeps } from './deps';
import { Login } from './login';
import { AuthHandle } from './sessions/handle';
import { SessionPolicy } from './sessions/session-policy';
import { SIGN_IN_TURNSTILE_ACTION, SignInManager } from './sign-in-manager';

type LoadEvent = Pick<RequestEvent, 'locals' | 'url'>;

/** The login page's server load: `export { loginLoad as load } from '@zeyolabs/kit/auth/loads'`.
 *  A signed-in visitor goes straight on to `next`. */
function loginLoad(event: LoadEvent) {
	const { accessEmail, user } = AuthHandle.locals(event as RequestEvent);
	const params = event.url.searchParams;
	const next = Login.safeNext(params.get('next') ?? '/');
	if (user) redirect(303, next);
	const { turnstile } = Auth.config();
	return {
		accessEmail,
		codeSent: params.has('code'),
		error: Login.errorMessage(params.get('error')),
		next,
		turnstileAction: SIGN_IN_TURNSTILE_ACTION,
		turnstileSiteKey: turnstile?.().siteKey() ?? null,
	};
}

/** For a settings page that manages passkeys. `fresh` says whether adding one is allowed now
 *  without signing in again. */
async function passkeysLoad(event: LoadEvent) {
	const { session, user } = AuthHandle.locals(event as RequestEvent);
	if (!session || !user) redirect(303, Auth.config().loginPath);
	return {
		fresh: SessionPolicy.isFresh(session),
		passkeys: await new SignInManager(AuthDeps.fromConfig()).listPasskeys(user.id),
	};
}

/** The invite page's load (`/invite?token=`): who invited whom to what. Signed-out visitors are
 *  already sent to the login page by the auth handle and come back here. */
async function inviteLoad(event: LoadEvent) {
	const { user } = AuthHandle.locals(event as RequestEvent);
	const token = event.url.searchParams.get('token') ?? '';
	const { accounts, db } = Auth.config();
	const invite = await new AccountService(db(), accounts).findInvite(token);
	return {
		error: event.url.searchParams.get('error'),
		invite: invite && { accountName: invite.account.name, email: invite.email },
		signedInAs: user?.email ?? null,
		token,
	};
}

export const AuthLoads = {
	invite: inviteLoad,
	login: loginLoad,
	passkeys: passkeysLoad,
};
