import { and, desc, eq, gt, lt, ne } from 'drizzle-orm';

import type { AuthDb } from '../config';
import type { AuthSession, AuthUser, SessionInfo, SessionMeta } from '../types';

import { Crypto } from '../../utils/crypto';
import { sessions, users } from '../schema';
import { Tokens } from '../tokens';
import { SessionPolicy } from './session-policy';

/** Sessions: the cookie is `<id>.<secret>` and only the secret's sha256 is stored. */
export class SessionService {
	constructor(private readonly db: AuthDb) {}

	/** Inserts a session and returns the `<id>.<secret>` cookie value. Also clears the user's
	 *  expired rows, so the table doesn't grow forever. */
	async create(userId: number, now = Date.now(), meta: SessionMeta = {}) {
		const id = Crypto.getRandomSecret(16);
		const secret = Crypto.getRandomSecret(32);
		const expiresAt = now + SessionPolicy.LIFETIME_MS;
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

	async delete(sessionId: string): Promise<void> {
		await this.db.delete(sessions).where(eq(sessions.id, sessionId));
	}

	/** Signs out one of `userId`'s sessions; `false` if it isn't theirs. */
	async deleteForUser(userId: number, id: string): Promise<boolean> {
		const deleted = await this.db
			.delete(sessions)
			.where(and(eq(sessions.id, id), eq(sessions.userId, userId)))
			.returning({ id: sessions.id });
		return deleted.length > 0;
	}

	/** Signs out every session of `userId` except `keepId`; returns how many ended. */
	async deleteOthers(userId: number, keepId: string): Promise<number> {
		const deleted = await this.db
			.delete(sessions)
			.where(and(eq(sessions.userId, userId), ne(sessions.id, keepId)))
			.returning({ id: sessions.id });
		return deleted.length;
	}

	/** A signed-in user's live sessions, most recently used first. */
	async list(userId: number, now = Date.now()): Promise<SessionInfo[]> {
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

	/** Pushes a session's expiry out to a full lifetime again; returns the new expiry. */
	async renew(sessionId: string, now = Date.now()) {
		const expiresAt = now + SessionPolicy.LIFETIME_MS;
		await this.db
			.update(sessions)
			.set({ expiresAt, lastUsedAt: now })
			.where(eq(sessions.id, sessionId));
		return expiresAt;
	}

	/** The live session and its user for a cookie value, or `null` if unknown, forged or expired. */
	async validate(
		token: string,
		now = Date.now()
	): Promise<null | { session: AuthSession; user: AuthUser }> {
		const split = Tokens.split(token);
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
}
