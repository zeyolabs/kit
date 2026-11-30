import type { ITurnstileClient } from '../cloudflare/turnstile/client';
import type { IMailClient } from '../email/base';
import type { EmailBrand } from '../utils/email';
import type { AuthDb } from './config';
import type { LoginError } from './login';
import type { AuthCodePurpose } from './schema';
import type {
	AuthenticationResponse,
	RegistrationResponse,
	RelyingParty,
} from './sessions/passkeys/passkeys';
import type { AuthSession, AuthUser, CodeBinding, CodeFailure, SessionMeta } from './types';

import { logger } from '../server/logger';
import { Crypto } from '../utils/crypto';
import { Schema } from '../utils/schema';
import { Allowlist } from './allowlist';
import { Codes } from './codes';
import { EmailCodeService } from './email-codes';
import { AuthEmails } from './emails';
import { PasskeyService } from './sessions/passkey-service';
import { PasskeyError, Passkeys } from './sessions/passkeys/passkeys';
import { SessionPolicy } from './sessions/session-policy';
import { SessionService } from './sessions/session-service';
import { UserService } from './users';

/** The `action` the sign-in form's Turnstile widget is rendered with (`turnstileAction` in the login data). */
export const SIGN_IN_TURNSTILE_ACTION = 'sign-in';

/** Everything the manager needs, passed in: it reads no global config, so a plain Worker can build one. */
export type SignInDeps = {
	brand: EmailBrand;
	/** A function, so building a manager just to read a session doesn't touch the secret store. */
	codeSecret: () => string;
	db: AuthDb;
	from: string;
	/** Who may sign in at all: checked when a code is requested and used, and on every request. */
	isAllowed: (email: string) => boolean | Promise<boolean>;
	/** A function for the same reason: a mail client is only built when a code is sent. */
	mail: () => IMailClient;
	onSignIn?: (user: AuthUser) => Promise<void>;
	turnstile: () => ITurnstileClient | null;
};

/** What the "email me a code" form asks for. */
export type EmailCodeRequest = {
	/** The Access identity the visitor already has, if the app sits behind Access. */
	accessEmail: null | string;
	email: unknown;
	/** The site's hostname, which the Turnstile token must have been solved on. */
	hostname: string;
	ip: null | string;
	/** The Turnstile token the widget put in the form. */
	turnstileToken: string;
};

/** A code for someone already signed in: to confirm it's them, or to move to a new address. */
export type UserCodeRequest = Extract<CodeBinding, { userId: number }> & {
	/** The address the account has now: what `change-email` codes are tied to. */
	email: string;
};

export type SignedIn = { session: { expiresAt: number; token: string }; user: AuthUser };
export type SignInResult = (SignedIn & { ok: true }) | { error: LoginError; ok: false };

export type Authenticated = {
	/** Set when the expiry was pushed out: the cookie must be sent again. */
	renewedExpiresAt: null | number;
	session: AuthSession;
	user: AuthUser;
};

/**
 * The sign-in flows: the bot check, the allowlist, issuing and emailing a code (and dropping it if
 * the email can't be sent), signing in with a code or a passkey, and the sessions and credentials
 * of a signed-in user. It calls the db services and the mail and Turnstile clients; cookies,
 * redirects and request parsing belong to the edge that calls it.
 */
export class SignInManager {
	private readonly passkeys: PasskeyService;
	private readonly sessions: SessionService;
	private readonly users: UserService;

	constructor(private readonly deps: SignInDeps) {
		this.passkeys = new PasskeyService(deps.db);
		this.sessions = new SessionService(deps.db);
		this.users = new UserService(deps.db);
	}

	/** The signed-in user a session cookie stands for, or `null` when it is unknown, expired, or its
	 *  user may no longer sign in (that session is ended). */
	async authenticate(token: string, accessEmail: null | string): Promise<Authenticated | null> {
		const live = await this.sessions.validate(token);
		const ok =
			live &&
			(await this.deps.isAllowed(live.user.email)) &&
			(!accessEmail || Allowlist.matches(accessEmail, live.user.email));
		if (!ok) {
			if (live) await this.sessions.delete(live.session.id);
			return null;
		}
		if (!SessionPolicy.needsRenewal(live.session.expiresAt, Date.now())) {
			return { renewedExpiresAt: null, session: live.session, user: live.user };
		}
		const expiresAt = await this.sessions.renew(live.session.id);
		return {
			renewedExpiresAt: expiresAt,
			session: { ...live.session, expiresAt },
			user: live.user,
		};
	}

	/**
	 * Uses up a code from `requestCode` and returns the user it belongs to (created if new), without
	 * starting a session: for a flow that grants its own credential, such as an OAuth consent.
	 */
	async confirmCode(
		cookie: string | undefined,
		code: unknown,
		accessEmail: null | string
	): Promise<{ error: LoginError; ok: false } | { ok: true; user: AuthUser }> {
		const verified = await this.codes().verify(cookie, code);
		if (!verified.ok) return verified;
		const refused = await this.refusal(verified.email, accessEmail);
		if (refused) return { error: refused, ok: false };
		return { ok: true, user: await this.users.findOrCreate(verified.email) };
	}

	deletePasskey(userId: number, id: string) {
		return this.passkeys.delete(userId, id);
	}

	endOtherSessions(userId: number, keepId: string) {
		return this.sessions.deleteOthers(userId, keepId);
	}

	endSession(sessionId: string) {
		return this.sessions.delete(sessionId);
	}

	endUserSession(userId: number, id: string) {
		return this.sessions.deleteForUser(userId, id);
	}

	listPasskeys(userId: number) {
		return this.passkeys.list(userId);
	}

	listSessions(userId: number) {
		return this.sessions.list(userId);
	}

	markReauthenticated(sessionId: string) {
		return this.sessions.markReauthenticated(sessionId);
	}

	async passkeyRegistrationOptions(user: AuthUser, relyingParty: RelyingParty, challenge: string) {
		const existing = await this.passkeys.list(user.id);
		return Passkeys.registrationOptions(
			relyingParty,
			user,
			challenge,
			existing.map((p) => p.id)
		);
	}

	async registerPasskey(input: {
		challenge: string;
		credential: RegistrationResponse;
		name: string;
		relyingParty: RelyingParty;
		userId: number;
	}): Promise<void> {
		const credential = await Passkeys.verifyRegistration(
			input.credential,
			input.challenge,
			input.relyingParty
		);
		await this.passkeys.save(input.userId, input.name, credential);
	}

	/**
	 * The "email me a code" form: the bot check (when the app has Turnstile on), the allowlist and
	 * Access identity, then a single-use code by email, typed on the page that asked.
	 * An email that may not sign in gets a cookie for a code that doesn't exist, so the answer
	 * doesn't reveal the allowlist; `cookie` is `null` when nothing new was issued.
	 */
	async requestCode(
		input: EmailCodeRequest
	): Promise<{ cookie: null | string; error: LoginError | null; sent: boolean }> {
		const turnstile = this.deps.turnstile();
		if (turnstile) {
			const human = await turnstile.verify({
				action: SIGN_IN_TURNSTILE_ACTION,
				hostname: input.hostname,
				ip: input.ip,
				token: input.turnstileToken,
			});
			if (!human) return { cookie: null, error: 'bot', sent: false };
		}
		const parsed = Schema.Email.safeParse(input.email);
		if (!parsed.success) return { cookie: null, error: 'send', sent: false };
		const email = parsed.data;

		const refused = await this.refusal(email, input.accessEmail);
		if (refused === 'not_allowed') {
			const decoy = `${Crypto.getRandomSecret(12)}.${Crypto.getRandomSecret(32)}`;
			return { cookie: decoy, error: null, sent: true };
		}
		if (refused) return { cookie: null, error: refused, sent: false };

		const issued = await this.codes().issue(email);
		if (!issued) return { cookie: null, error: null, sent: true };
		if (!(await this.deliver(issued, email, 'sign-in'))) {
			return { cookie: null, error: 'send', sent: false };
		}
		return { cookie: issued.cookie, error: null, sent: true };
	}

	/**
	 * A code for someone who is already signed in, bound to them and to what it is for. The caller
	 * sets `cookie` under its own name (so it can't be mistaken for a sign-in code) and passes the
	 * same `purpose` and `userId` to `verifyUserCode`. A `change-email` code goes to `newEmail`.
	 */
	async requestUserCode(
		input: UserCodeRequest
	): Promise<{ cookie: null | string; error: 'limited' | 'send' | null }> {
		const { email, ...binding } = input;
		const issued = await this.codes().issue(email, binding);
		if (!issued) return { cookie: null, error: 'limited' };
		const to = 'newEmail' in input && input.newEmail ? input.newEmail : email;
		if (!(await this.deliver(issued, to, input.purpose))) return { cookie: null, error: 'send' };
		return { cookie: issued.cookie, error: null };
	}

	/** Verifies a code from `requestCode` and, if the address may sign in, starts a session. */
	async signInWithCode(
		cookie: string | undefined,
		code: unknown,
		options: { accessEmail: null | string; meta?: SessionMeta }
	): Promise<SignInResult> {
		const confirmed = await this.confirmCode(cookie, code, options.accessEmail);
		return confirmed.ok ? this.start(confirmed.user, options.meta) : confirmed;
	}

	/** Verifies a passkey assertion and starts a session. Throws a `PasskeyError` if it doesn't verify. */
	async signInWithPasskey(input: {
		accessEmail: null | string;
		challenge: string;
		credential: AuthenticationResponse;
		meta?: SessionMeta;
		relyingParty: RelyingParty;
	}): Promise<SignInResult> {
		const passkey = await this.passkeys.find(input.credential.rawId);
		if (!passkey) throw new PasskeyError('Unknown passkey');
		const signCount = await Passkeys.verifyAuthentication(
			input.credential,
			input.challenge,
			input.relyingParty,
			passkey
		);
		const user = await this.users.find(passkey.userId);
		const refused = await this.refusal(user.email, input.accessEmail);
		if (refused) return { error: refused, ok: false };
		await this.passkeys.recordUse(passkey.id, signCount);
		return this.start(user, input.meta);
	}

	verifyUserCode(
		cookie: string | undefined,
		code: unknown,
		binding: Extract<CodeBinding, { userId: number }>
	): Promise<
		{ email: string; newEmail: null | string; ok: true } | { error: CodeFailure; ok: false }
	> {
		return this.codes().verify(cookie, code, binding);
	}

	private codes(): EmailCodeService {
		return new EmailCodeService(this.deps.db, this.deps.codeSecret());
	}

	/** Emails an issued code; if that fails the code is dropped, so no live code goes unsent. */
	private async deliver(
		issued: { code: string; id: string },
		to: string,
		purpose: AuthCodePurpose
	): Promise<boolean> {
		const { brand, from } = this.deps;
		try {
			await this.deps.mail().deliver({
				from,
				fromName: brand.name,
				to,
				...AuthEmails.code(brand, {
					code: issued.code,
					email: to,
					expiresInMinutes: Codes.TTL_MS / 60_000,
					purpose,
				}),
			});
			return true;
		} catch (err) {
			await this.codes().discard(issued.id);
			logger.error(err, { op: `auth.code.${purpose}.send` });
			return false;
		}
	}

	/** Checks an email against the allowlist and the Access identity. */
	private async refusal(email: string, accessEmail: null | string): Promise<LoginError | null> {
		if (!(await this.deps.isAllowed(email))) return 'not_allowed';
		if (accessEmail && !Allowlist.matches(accessEmail, email)) return 'mismatch';
		return null;
	}

	private async start(user: AuthUser, meta?: SessionMeta): Promise<SignInResult> {
		const { expiresAt, token } = await this.sessions.create(user.id, Date.now(), meta);
		await this.deps.onSignIn?.(user);
		return { ok: true, session: { expiresAt, token }, user };
	}
}
