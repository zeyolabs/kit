import { and, desc, eq, gt, lt, ne, sql } from 'drizzle-orm';

import type { ITurnstileClient } from '../cloudflare/turnstile/client';
import type { AuthDb } from './config';
import type { LoginError } from './login';
import type { Passkeys } from './sessions/passkeys/passkeys';

import { logger } from '../server/logger';
import { Crypto } from '../utils/crypto';
import { Schema } from '../utils/schema';
import { Allowlist } from './allowlist';
import { Auth } from './config';
import { AuthEmails } from './emails';
import { type AuthCodePurpose, authCodes, passkeys, sessions, users } from './schema';

export type AuthSession = {
	createdAt: number;
	expiresAt: number;
	id: string;
	reauthenticatedAt: number;
};

/** A live session as listed for its owner. */
export type SessionInfo = {
	createdAt: number;
	expiresAt: number;
	id: string;
	ipAddress: null | string;
	lastUsedAt: number;
	userAgent: null | string;
};

export type AuthUser = { avatarUrl: null | string; email: string; id: number; name: string };
export type SessionMeta = { ipAddress?: null | string; userAgent?: null | string };

/** The `action` the sign-in form's Turnstile widget is rendered with (`turnstileAction` in the login data). */
export const SIGN_IN_TURNSTILE_ACTION = 'sign-in';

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

/** What a code is for: signing in, or (for someone already signed in) confirming it's them or
 *  moving to a new address. The last two are bound to the user, so a code can't be used by another. */
export type CodeBinding =
	| { newEmail?: string; purpose: 'change-email'; userId: number }
	| { purpose: 'reauth'; userId: number }
	| { purpose?: 'sign-in' };

export type UserCodeRequest = Extract<CodeBinding, { userId: number }> & {
	/** The address the account has now: what `change-email` codes are tied to. */
	email: string;
};

export type CodeFailure = Extract<LoginError, 'code_expired' | 'code_invalid' | 'code_locked'>;

/**
 * Everything that proves who someone is, in one service: sessions, emailed single-use codes,
 * passkey credentials and the users behind them. Framework-agnostic: it takes the db, so a plain
 * Worker (no SvelteKit, no `configureAuth`) can use it too. With a `TurnstileClient`, the
 * email form is bot-checked before anything else.
 *
 * Sessions: the cookie is `<id>.<secret>` and only the secret's sha256 is stored. Codes: only an
 * HMAC of the code is stored, and each is used up by a single atomic DELETE, so two requests can't
 * both sign in.
 */
export class SignInService {
	static readonly CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
	/** Wrong guesses one code survives, however many requests they come in: 5 of 2^30. */
	static readonly CODE_ATTEMPTS = 5;
	static readonly CODE_LENGTH = 6;
	static readonly CODE_TTL_MS = 10 * 60 * 1000;
	/** Session cookie: host-only unless the app sets `cookieDomain`, `secure` always (browsers
	 *  treat localhost as secure). */
	static readonly cookieAttributes = {
		httpOnly: true,
		path: '/',
		sameSite: 'lax',
		secure: true,
	} as const;
	static readonly MAX_LIVE_CODES = 3;
	/** How long after signing in, or confirming it's them again, sensitive actions are allowed: a
	 *  stolen session cookie can't quietly plant a lasting credential. */
	static readonly REAUTH_WINDOW_MS = 15 * 60 * 1000;

	/** Session lifetime and sliding renewal: a session used with less than `RENEW_BELOW_MS` left
	 *  is pushed out to a full `SESSION_LIFETIME_MS` again. */
	static readonly SESSION_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;

	static readonly SESSION_RENEW_BELOW_MS = 15 * 24 * 60 * 60 * 1000;

	constructor(
		private readonly db: AuthDb,
		private readonly turnstile: ITurnstileClient | null = null
	) {}

	/** Six characters of a 32-symbol alphabet without look-alikes: 30 bits, no modulo bias. */
	static generateCode(): string {
		const bytes = crypto.getRandomValues(new Uint8Array(SignInService.CODE_LENGTH));
		return Array.from(bytes, (byte) => SignInService.CODE_ALPHABET[byte & 31]).join('');
	}

	static isFresh(session: Pick<AuthSession, 'reauthenticatedAt'>, now = Date.now()): boolean {
		return now - session.reauthenticatedAt <= SignInService.REAUTH_WINDOW_MS;
	}

	static needsRenewal(expiresAt: number, now: number): boolean {
		return expiresAt - now < SignInService.SESSION_RENEW_BELOW_MS;
	}

	/** Case, spaces and dashes don't matter when typing a code. */
	static normaliseCode(input: unknown): string {
		return String(input ?? '')
			.toUpperCase()
			.replace(/[\s-]/g, '');
	}

	/** Checks an email against the allowlist and the Access identity. */
	static async refusal(email: string, accessEmail: null | string): Promise<LoginError | null> {
		if (!(await Auth.config().isAllowed(email))) return 'not_allowed';
		if (accessEmail && !Allowlist.matches(accessEmail, email)) return 'mismatch';
		return null;
	}

	/** Split a `<id>.<secret>` session cookie value. `null` unless it is exactly two parts. */
	static splitToken(token: string): null | { id: string; secret: string } {
		const parts = token.split('.');
		if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
		return { id: parts[0], secret: parts[1] };
	}

	private static codeDigest(id: string, code: string): Promise<string> {
		const secret = Auth.config().codeSecret?.();
		if (!secret) throw new Error('Auth.configure() needs codeSecret to sign in with codes');
		return Crypto.hmacSha256(secret, `${id}:${code}`);
	}

	/** Inserts a session (hashed secret) and returns the `<id>.<secret>` cookie value. Also clears the
	 *  user's expired rows, so the table doesn't grow forever. */
	async createSession(userId: number, now = Date.now(), meta: SessionMeta = {}) {
		const id = Crypto.getRandomSecret(16);
		const secret = Crypto.getRandomSecret(32);
		const expiresAt = now + SignInService.SESSION_LIFETIME_MS;
		await this.db
			.delete(sessions)
			.where(and(eq(sessions.userId, userId), lt(sessions.expiresAt, now)));
		await this.db.insert(sessions).values({
			createdAt: now,
			expiresAt,
			id,
			ipAddress: meta.ipAddress ?? null,
			lastUsedAt: now,
			reauthenticatedAt: now,
			secretHash: await Crypto.hashSecret(secret),
			userAgent: meta.userAgent ?? null,
			userId,
		});
		return { expiresAt, id, token: `${id}.${secret}` };
	}

	/** Signs out every session of `userId` except `keepId`; returns how many ended. */
	async deleteOtherSessions(userId: number, keepId: string): Promise<number> {
		const deleted = await this.db
			.delete(sessions)
			.where(and(eq(sessions.userId, userId), ne(sessions.id, keepId)))
			.returning({ id: sessions.id });
		return deleted.length;
	}

	/** Deletes one of `userId`'s passkeys; `false` if it isn't theirs. */
	async deletePasskey(userId: number, id: string): Promise<boolean> {
		const deleted = await this.db
			.delete(passkeys)
			.where(and(eq(passkeys.id, id), eq(passkeys.userId, userId)))
			.returning({ id: passkeys.id });
		return deleted.length > 0;
	}

	async deleteSession(sessionId: string): Promise<void> {
		await this.db.delete(sessions).where(eq(sessions.id, sessionId));
	}

	/** Signs out one of `userId`'s sessions; `false` if it isn't theirs. */
	async deleteUserSession(userId: number, id: string): Promise<boolean> {
		const deleted = await this.db
			.delete(sessions)
			.where(and(eq(sessions.id, id), eq(sessions.userId, userId)))
			.returning({ id: sessions.id });
		return deleted.length > 0;
	}

	async findOrCreateUser(email: string): Promise<AuthUser> {
		const normalized = email.trim().toLowerCase();
		await this.db
			.insert(users)
			.values({ email: normalized, name: normalized.split('@')[0] })
			.onConflictDoNothing({ target: users.email });
		const [user] = await this.db.select().from(users).where(eq(users.email, normalized)).limit(1);
		const { avatarUrl, id, name } = user;
		return { avatarUrl, email: normalized, id, name };
	}

	async findPasskey(id: string) {
		const [row] = await this.db.select().from(passkeys).where(eq(passkeys.id, id)).limit(1);
		return row ?? null;
	}

	/** The user for `email`, created on first sign-in with the email's local part as their name. */
	/** A user by id. */
	async findUser(id: number): Promise<AuthUser> {
		const [user] = await this.db.select().from(users).where(eq(users.id, id)).limit(1);
		return user;
	}

	/** A fresh code for `email` and the cookie value that binds it to this browser, or `null` when
	 *  `email` already has `SignInService.MAX_LIVE_CODES` live ones for this purpose. */
	async issueCode(email: string, options: CodeBinding & { now?: number } = {}) {
		const now = options.now ?? Date.now();
		const purpose = options.purpose ?? 'sign-in';
		await this.db
			.delete(authCodes)
			.where(and(eq(authCodes.email, email), lt(authCodes.expiresAt, now)));
		const live = await this.db
			.select({ id: authCodes.id })
			.from(authCodes)
			.where(and(eq(authCodes.email, email), eq(authCodes.purpose, purpose)));
		if (live.length >= SignInService.MAX_LIVE_CODES) return null;

		const id = Crypto.getRandomSecret(12);
		const secret = Crypto.getRandomSecret(32);
		const code = SignInService.generateCode();
		await this.db.insert(authCodes).values({
			codeHash: await SignInService.codeDigest(id, code),
			createdAt: now,
			email,
			expiresAt: now + SignInService.CODE_TTL_MS,
			id,
			newEmail: 'newEmail' in options ? (options.newEmail ?? null) : null,
			purpose,
			secretHash: await Crypto.hashSecret(secret),
			userId: 'userId' in options ? options.userId : null,
		});
		return { code, cookie: `${id}.${secret}`, id };
	}

	async listPasskeys(userId: number) {
		return this.db
			.select({
				createdAt: passkeys.createdAt,
				id: passkeys.id,
				lastUsedAt: passkeys.lastUsedAt,
				name: passkeys.name,
			})
			.from(passkeys)
			.where(eq(passkeys.userId, userId))
			.orderBy(passkeys.createdAt);
	}

	/** A signed-in user's live sessions, most recently used first. */
	async listSessions(userId: number, now = Date.now()): Promise<SessionInfo[]> {
		return this.db
			.select({
				createdAt: sessions.createdAt,
				expiresAt: sessions.expiresAt,
				id: sessions.id,
				ipAddress: sessions.ipAddress,
				lastUsedAt: sessions.lastUsedAt,
				userAgent: sessions.userAgent,
			})
			.from(sessions)
			.where(and(eq(sessions.userId, userId), gt(sessions.expiresAt, now)))
			.orderBy(desc(sessions.lastUsedAt));
	}

	/** Records that the session just proved who it is again (a confirmed code or passkey). */
	async markReauthenticated(sessionId: string, now = Date.now()): Promise<void> {
		await this.db
			.update(sessions)
			.set({ reauthenticatedAt: now })
			.where(eq(sessions.id, sessionId));
	}

	async recordPasskeyUse(id: string, signCount: number, now = Date.now()): Promise<void> {
		await this.db.update(passkeys).set({ lastUsedAt: now, signCount }).where(eq(passkeys.id, id));
	}

	/** Pushes a session's expiry out to a full lifetime again; returns the new expiry. */
	async renewSession(sessionId: string, now = Date.now()) {
		const expiresAt = now + SignInService.SESSION_LIFETIME_MS;
		await this.db
			.update(sessions)
			.set({ expiresAt, lastUsedAt: now })
			.where(eq(sessions.id, sessionId));
		return expiresAt;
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
		if (this.turnstile) {
			const human = await this.turnstile.verify({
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

		const refused = await SignInService.refusal(email, input.accessEmail);
		if (refused === 'not_allowed') {
			const decoy = `${Crypto.getRandomSecret(12)}.${Crypto.getRandomSecret(32)}`;
			return { cookie: decoy, error: null, sent: true };
		}
		if (refused) return { cookie: null, error: refused, sent: false };

		const issued = await this.issueCode(email);
		if (!issued) return { cookie: null, error: null, sent: true };
		if (!(await this.deliverCode(issued, email, 'sign-in'))) {
			return { cookie: null, error: 'send', sent: false };
		}
		return { cookie: issued.cookie, error: null, sent: true };
	}

	/**
	 * A code for someone who is already signed in, bound to them and to what it is for. The caller
	 * sets `cookie` under its own name (so it can't be mistaken for a sign-in code) and passes the
	 * same `purpose` and `userId` to `verifyCode`. A `change-email` code goes to `newEmail`.
	 */
	async requestUserCode(
		input: UserCodeRequest
	): Promise<{ cookie: null | string; error: 'limited' | 'send' | null }> {
		const { email, ...binding } = input;
		const issued = await this.issueCode(email, binding);
		if (!issued) return { cookie: null, error: 'limited' };
		const to = 'newEmail' in input && input.newEmail ? input.newEmail : email;
		if (!(await this.deliverCode(issued, to, input.purpose)))
			return { cookie: null, error: 'send' };
		return { cookie: issued.cookie, error: null };
	}

	async savePasskey(
		userId: number,
		name: string,
		credential: Awaited<ReturnType<typeof Passkeys.verifyRegistration>>,
		now = Date.now()
	): Promise<void> {
		await this.db.insert(passkeys).values({ ...credential, createdAt: now, name, userId });
	}

	/** The live session and its user for a cookie value, or `null` if unknown, forged or expired. */
	async validateSession(
		token: string,
		now = Date.now()
	): Promise<null | { session: AuthSession; user: AuthUser }> {
		const split = SignInService.splitToken(token);
		if (!split) return null;
		const [row] = await this.db
			.select({
				secretHash: sessions.secretHash,
				session: {
					createdAt: sessions.createdAt,
					expiresAt: sessions.expiresAt,
					id: sessions.id,
					reauthenticatedAt: sessions.reauthenticatedAt,
				},
				user: { avatarUrl: users.avatarUrl, email: users.email, id: users.id, name: users.name },
			})
			.from(sessions)
			.innerJoin(users, eq(users.id, sessions.userId))
			.where(eq(sessions.id, split.id))
			.limit(1);
		if (!row || !(await Crypto.verifySecret(split.secret, row.secretHash))) return null;
		if (row.session.expiresAt <= now) return null;
		return { session: row.session, user: row.user };
	}

	/**
	 * Uses a code up and returns its email. `purpose` and `userId` must match what the code was
	 * issued for. Every try counts against the code in the database, so
	 * guesses are capped per code however they are spread over requests; a decoy, a used code and a
	 * wrong secret all answer `code_invalid`.
	 */
	async verifyCode(
		cookie: string | undefined,
		input: unknown,
		options: CodeBinding & { now?: number } = {}
	): Promise<
		{ email: string; newEmail: null | string; ok: true } | { error: CodeFailure; ok: false }
	> {
		const now = options.now ?? Date.now();
		const split = cookie ? SignInService.splitToken(cookie) : null;
		if (!split) return { error: 'code_expired', ok: false };
		const [row] = await this.db.select().from(authCodes).where(eq(authCodes.id, split.id)).limit(1);
		if (!row || !(await Crypto.verifySecret(split.secret, row.secretHash))) {
			return { error: 'code_invalid', ok: false };
		}
		const purpose = options.purpose ?? 'sign-in';
		const boundUser = 'userId' in options ? options.userId : null;
		const wrongFlow =
			row.purpose !== purpose || (purpose !== 'sign-in' && row.userId !== boundUser);
		if (wrongFlow) return { error: 'code_invalid', ok: false };
		if (row.expiresAt <= now) {
			await this.db.delete(authCodes).where(eq(authCodes.id, row.id));
			return { error: 'code_expired', ok: false };
		}

		const [counted] = await this.db
			.update(authCodes)
			.set({ attempts: sql`${authCodes.attempts} + 1` })
			.where(and(eq(authCodes.id, row.id), lt(authCodes.attempts, SignInService.CODE_ATTEMPTS)))
			.returning({ attempts: authCodes.attempts });
		if (!counted) {
			await this.db.delete(authCodes).where(eq(authCodes.id, row.id));
			return { error: 'code_locked', ok: false };
		}

		const digest = await SignInService.codeDigest(row.id, SignInService.normaliseCode(input));
		if (!Crypto.timingSafeEquals(digest, row.codeHash)) return { error: 'code_invalid', ok: false };
		const deleted = await this.db
			.delete(authCodes)
			.where(eq(authCodes.id, row.id))
			.returning({ id: authCodes.id });
		return deleted.length > 0
			? { email: row.email, newEmail: row.newEmail, ok: true }
			: { error: 'code_invalid', ok: false };
	}

	/** Emails an issued code; if that fails the code is dropped, so no live code goes unsent. */
	private async deliverCode(
		issued: { code: string; id: string },
		to: string,
		purpose: AuthCodePurpose
	): Promise<boolean> {
		try {
			const { emailBrand, emailFrom } = Auth.config();
			await Auth.config()
				.email()
				.deliver({
					from: emailFrom,
					fromName: emailBrand.name,
					to,
					...AuthEmails.code(emailBrand, {
						code: issued.code,
						email: to,
						expiresInMinutes: SignInService.CODE_TTL_MS / 60_000,
						purpose,
					}),
				});
			return true;
		} catch (err) {
			await this.db.delete(authCodes).where(eq(authCodes.id, issued.id));
			logger.error(err, { op: `auth.code.${purpose}.send` });
			return false;
		}
	}
}
