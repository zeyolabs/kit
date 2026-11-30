import { eq } from 'drizzle-orm';

import type { AuthDb } from './config';
import type { AuthUser } from './types';

import { users } from './schema';

export class UserService {
	constructor(private readonly db: AuthDb) {}

	async find(id: number): Promise<AuthUser> {
		const [user] = await this.db.select().from(users).where(eq(users.id, id)).limit(1);
		return user;
	}

	/** The user for `email`, created on first sign-in with the email's local part as their name. */
	async findOrCreate(email: string): Promise<AuthUser> {
		const normalized = email.trim().toLowerCase();
		await this.db
			.insert(users)
			.values({ email: normalized, name: normalized.split('@')[0] })
			.onConflictDoNothing({ target: users.email });
		const [user] = await this.db.select().from(users).where(eq(users.email, normalized)).limit(1);
		const { avatarUrl, id, name } = user;
		return { avatarUrl, email: normalized, id, name };
	}
}
