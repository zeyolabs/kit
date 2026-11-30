import type { RequestEvent } from '@sveltejs/kit';

import { json, redirect } from '@sveltejs/kit';
import { z } from 'zod';

import type { LoginError } from './login';
import type { AuthUser } from './types';

import { logger } from '../server/logger';
import { ServiceError } from '../utils/errors';
import { AccountService } from './accounts/accounts';
import { Codes } from './codes';
import { Auth } from './config';
import { AuthDeps } from './deps';
import { Login } from './login';
import { AuthHandle } from './sessions/handle';
import {
	AuthenticationResponse,
	PasskeyError,
	Passkeys,
	RegistrationResponse,
	type RelyingParty,
} from './sessions/passkeys/passkeys';
import { SessionPolicy } from './sessions/session-policy';
import { SignInManager } from './sign-in-manager';

const CHALLENGE_MAX_AGE = 5 * 60;
const MAX_USER_AGENT_LENGTH = 512;

/**
 * The auth endpoints for one request (`routes.ts` dispatches to it): the email code, the passkey
 * ceremonies, sign-out and accepting an invite. It owns what is specific to the request (form and
 * JSON parsing, cookies, redirects) and leaves the sign-in rules to `SignInManager`.
 */
export class AuthEndpoints {
	private readonly manager: SignInManager;

	constructor(private readonly event: RequestEvent) {
		this.manager = new SignInManager(AuthDeps.fromConfig());
	}

	/** Accepts an invite for the signed-in user (the invite page posts here) and opens the account. */
	async acceptInvite(): Promise<never> {
		const form = await this.event.request.formData();
		const token = String(form.get('token') ?? '');
		const { user } = AuthHandle.locals(this.event);
		const invitePage = `${Auth.config().invitePath}?token=${encodeURIComponent(token)}`;
		if (!user) this.toLogin(null, invitePage);
		const { accounts, db } = Auth.config();
		const account = await new AccountService(db(), accounts)
			.acceptInvite(token, user)
			.catch((err: unknown) => {
				if (err instanceof ServiceError) redirect(303, `${invitePage}&error=${err.status}`);
				throw err;
			});
		redirect(303, Auth.config().accountHome(account.slug));
	}

	async codeRequest(): Promise<never> {
		const form = await this.event.request.formData();
		const next = Login.safeNext(form.get('next'));
		const { cookie, error } = await this.manager.requestCode({
			accessEmail: AuthHandle.locals(this.event).accessEmail,
			email: form.get('email'),
			hostname: this.event.url.hostname,
			ip: this.clientAddress(),
			turnstileToken: String(form.get('turnstileToken') ?? ''),
		});
		if (cookie) {
			this.event.cookies.set(this.codeCookie(), cookie, {
				...SessionPolicy.cookieAttributes,
				maxAge: Codes.TTL_MS / 1000,
				path: '/auth',
				sameSite: 'strict',
			});
		}
		this.toLogin(error, next, !error);
	}

	async codeVerify(): Promise<never> {
		const form = await this.event.request.formData();
		const next = Login.safeNext(form.get('next'));
		const result = await this.manager.signInWithCode(
			this.event.cookies.get(this.codeCookie()),
			form.get('code'),
			{ accessEmail: AuthHandle.locals(this.event).accessEmail, meta: this.sessionMeta() }
		);
		if (result.ok || !result.error.startsWith('code_')) {
			this.event.cookies.delete(this.codeCookie(), { path: '/auth' });
		}
		if (!result.ok) this.toLogin(result.error, next, result.error === 'code_invalid');
		this.setSessionCookie(result.session);
		redirect(303, next);
	}

	async logout(): Promise<never> {
		const { session } = AuthHandle.locals(this.event);
		if (session) await this.manager.endSession(session.id);
		this.event.cookies.delete(Auth.config().cookieName, {
			domain: Auth.config().cookieDomain,
			path: '/',
		});
		redirect(303, Auth.config().loginPath);
	}

	async passkeyDelete(): Promise<never> {
		const form = await this.event.request.formData();
		const next = Login.safeNext(form.get('next'));
		const user = this.sessionUser(false);
		if (user instanceof Response) this.toLogin(null, next);
		await this.manager.deletePasskey(user.id, String(form.get('id') ?? ''));
		redirect(303, next);
	}

	async passkeyLogin(): Promise<Response> {
		const body = z
			.object({ credential: AuthenticationResponse, next: z.string().optional() })
			.safeParse(await this.event.request.json().catch(() => null));
		if (!body.success) return json({ message: 'Malformed request' }, { status: 400 });
		try {
			const result = await this.manager.signInWithPasskey({
				accessEmail: AuthHandle.locals(this.event).accessEmail,
				challenge: this.takeChallenge(),
				credential: body.data.credential,
				meta: this.sessionMeta(),
				relyingParty: this.relyingParty(),
			});
			if (!result.ok) return json({ code: result.error, message: 'Not allowed' }, { status: 403 });
			this.setSessionCookie(result.session);
			return json({ redirect: Login.safeNext(body.data.next) });
		} catch (err) {
			if (!(err instanceof PasskeyError)) throw err;
			logger.warn(`passkey sign-in refused: ${err.message}`);
			return json({ message: 'That passkey could not be verified' }, { status: 400 });
		}
	}

	passkeyLoginOptions(): Response {
		return json(Passkeys.authenticationOptions(this.relyingParty(), this.setChallenge()));
	}

	async passkeyRegister(): Promise<Response> {
		const user = this.sessionUser(true);
		if (user instanceof Response) return user;
		const body = z
			.object({ credential: RegistrationResponse, name: z.string().trim().max(60).optional() })
			.safeParse(await this.event.request.json().catch(() => null));
		if (!body.success) return json({ message: 'Malformed request' }, { status: 400 });
		try {
			await this.manager.registerPasskey({
				challenge: this.takeChallenge(),
				credential: body.data.credential,
				name: body.data.name || 'Passkey',
				relyingParty: this.relyingParty(),
				userId: user.id,
			});
			return json({ ok: true });
		} catch (err) {
			if (!(err instanceof PasskeyError)) throw err;
			logger.warn(`passkey registration refused: ${err.message}`);
			return json({ message: 'That passkey could not be added' }, { status: 400 });
		}
	}

	async passkeyRegisterOptions(): Promise<Response> {
		const user = this.sessionUser(true);
		if (user instanceof Response) return user;
		return json(
			await this.manager.passkeyRegistrationOptions(user, this.relyingParty(), this.setChallenge())
		);
	}

	private challengeCookie(): string {
		return `${Auth.config().cookieName}_challenge`;
	}

	// getClientAddress() throws when the address is unknown (wrangler dev, LAN peers).
	private clientAddress(): null | string {
		try {
			return this.event.getClientAddress();
		} catch {
			return null;
		}
	}

	private codeCookie(): string {
		return `${Auth.config().cookieName}_code`;
	}

	private relyingParty(): RelyingParty {
		const { appName, passkeyRpId } = Auth.config();
		return {
			id: passkeyRpId ?? this.event.url.hostname,
			name: appName,
			origin: this.event.url.origin,
		};
	}

	private sessionMeta() {
		return {
			ipAddress: this.clientAddress(),
			userAgent: this.event.request.headers.get('user-agent')?.slice(0, MAX_USER_AGENT_LENGTH),
		};
	}

	/** Adding or removing a passkey needs a session, and adding one needs a recent sign-in. */
	private sessionUser(fresh: boolean): AuthUser | Response {
		const { session, user } = AuthHandle.locals(this.event);
		if (!session || !user) return json({ message: 'Sign in first' }, { status: 401 });
		if (fresh && !SessionPolicy.isFresh(session)) {
			return json(
				{ message: 'For security, sign in again before adding a passkey', reauth: true },
				{ status: 403 }
			);
		}
		return user;
	}

	private setChallenge(): string {
		const challenge = Passkeys.newChallenge();
		this.event.cookies.set(this.challengeCookie(), challenge, {
			...SessionPolicy.cookieAttributes,
			maxAge: CHALLENGE_MAX_AGE,
			path: '/auth/passkey',
			sameSite: 'strict',
		});
		return challenge;
	}

	private setSessionCookie({ expiresAt, token }: { expiresAt: number; token: string }): void {
		this.event.cookies.set(Auth.config().cookieName, token, {
			...SessionPolicy.cookieAttributes,
			domain: Auth.config().cookieDomain,
			expires: new Date(expiresAt),
		});
	}

	/** The pending challenge, used up: each one answers exactly one ceremony. */
	private takeChallenge(): string {
		const challenge = this.event.cookies.get(this.challengeCookie());
		this.event.cookies.delete(this.challengeCookie(), { path: '/auth/passkey' });
		if (!challenge) throw new PasskeyError('No pending challenge');
		return challenge;
	}

	private toLogin(error: LoginError | null, next: string, codeSent = false): never {
		const params = new URLSearchParams();
		if (error) params.set('error', error);
		if (codeSent) params.set('code', '1');
		if (next !== '/') params.set('next', next);
		const query = params.toString();
		redirect(303, `${Auth.config().loginPath}${query ? `?${query}` : ''}`);
	}
}
