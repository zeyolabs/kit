import { and, eq } from 'drizzle-orm';

import type { AuthDb } from '../config';
import type { Passkeys } from './passkeys/passkeys';

import { passkeys } from '../schema';

export class PasskeyService {
	constructor(private readonly db: AuthDb) {}

	/** Deletes one of `userId`'s passkeys; `false` if it isn't theirs. */
	async delete(userId: number, id: string): Promise<boolean> {
		const deleted = await this.db
			.delete(passkeys)
			.where(and(eq(passkeys.id, id), eq(passkeys.userId, userId)))
			.returning({ id: passkeys.id });
		return deleted.length > 0;
	}

	async find(id: string) {
		const [row] = await this.db.select().from(passkeys).where(eq(passkeys.id, id)).limit(1);
		return row ?? null;
	}

	async list(userId: number) {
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

	async recordUse(id: string, signCount: number, now = Date.now()): Promise<void> {
		await this.db.update(passkeys).set({ lastUsedAt: now, signCount }).where(eq(passkeys.id, id));
	}

	async save(
		userId: number,
		name: string,
		credential: Awaited<ReturnType<typeof Passkeys.verifyRegistration>>,
		now = Date.now()
	): Promise<void> {
		await this.db.insert(passkeys).values({ ...credential, createdAt: now, name, userId });
	}
}
