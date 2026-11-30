import { and, eq, lt, sql } from 'drizzle-orm';

import type { AuthDb } from './config';
import type { CodeBinding, CodeFailure } from './types';

import { Crypto } from '../utils/crypto';
import { Codes } from './codes';
import { authCodes } from './schema';
import { Tokens } from './tokens';

export type VerifyResult =
	{ email: string; newEmail: null | string; ok: true } | { error: CodeFailure; ok: false };

/**
 * Emailed single-use codes. The browser that asked holds `<id>.<secret>` in a cookie, so a code
 * only works there; only an HMAC of the code (under `codeSecret`) and the secret's sha256 are
 * stored. This service never sends mail: it hands the code back to whoever does.
 */
export class EmailCodeService {
	constructor(
		private readonly db: AuthDb,
		private readonly codeSecret: string
	) {}

	/** Drops a code that could not be sent, so no live code goes unsent. */
	async discard(id: string): Promise<void> {
		await this.db.delete(authCodes).where(eq(authCodes.id, id));
	}

	/** A fresh code for `email` and the cookie value that binds it to this browser, or `null` when
	 *  `email` already has `Codes.MAX_LIVE` live ones for this purpose. */
	async issue(email: string, options: CodeBinding & { now?: number } = {}) {
		const now = options.now ?? Date.now();
		const purpose = options.purpose ?? 'sign-in';
		await this.db
			.delete(authCodes)
			.where(and(eq(authCodes.email, email), lt(authCodes.expiresAt, now)));
		const live = await this.db
			.select({ id: authCodes.id })
			.from(authCodes)
			.where(and(eq(authCodes.email, email), eq(authCodes.purpose, purpose)));
		if (live.length >= Codes.MAX_LIVE) return null;

		const id = Crypto.getRandomSecret(12);
		const secret = Crypto.getRandomSecret(32);
		const code = Codes.generate();
		await this.db.insert(authCodes).values({
			codeHash: await Codes.digest(this.codeSecret, id, code),
			createdAt: now,
			email,
			expiresAt: now + Codes.TTL_MS,
			id,
			newEmail: 'newEmail' in options ? (options.newEmail ?? null) : null,
			purpose,
			secretHash: await Crypto.hashSecret(secret),
			userId: 'userId' in options ? options.userId : null,
		});
		return { code, cookie: `${id}.${secret}`, id };
	}

	/**
	 * Uses a code up and returns its email. `purpose` and `userId` must match what the code was
	 * issued for. Every try counts against the code in the database, so guesses are capped per code
	 * however they are spread over requests; a decoy, a used code and a wrong secret all answer
	 * `code_invalid`.
	 */
	async verify(
		cookie: string | undefined,
		input: unknown,
		options: CodeBinding & { now?: number } = {}
	): Promise<VerifyResult> {
		const now = options.now ?? Date.now();
		const split = cookie ? Tokens.split(cookie) : null;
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
			await this.discard(row.id);
			return { error: 'code_expired', ok: false };
		}

		const [counted] = await this.db
			.update(authCodes)
			.set({ attempts: sql`${authCodes.attempts} + 1` })
			.where(and(eq(authCodes.id, row.id), lt(authCodes.attempts, Codes.ATTEMPTS)))
			.returning({ attempts: authCodes.attempts });
		if (!counted) {
			await this.discard(row.id);
			return { error: 'code_locked', ok: false };
		}

		const digest = await Codes.digest(this.codeSecret, row.id, Codes.normalise(input));
		if (!Crypto.timingSafeEquals(digest, row.codeHash)) return { error: 'code_invalid', ok: false };
		const deleted = await this.db
			.delete(authCodes)
			.where(eq(authCodes.id, row.id))
			.returning({ id: authCodes.id });
		return deleted.length > 0
			? { email: row.email, newEmail: row.newEmail, ok: true }
			: { error: 'code_invalid', ok: false };
	}
}
