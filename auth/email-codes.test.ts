import { beforeEach, describe, expect, it } from 'vitest';

import type { AuthDb } from './config';

import { createTestDb } from './__fixtures__/db';
import { Codes } from './codes';
import { emailCodeConformance } from './conformance/email-codes';
import { EmailCodeService } from './email-codes';
import { authCodes } from './schema';
import { UserService } from './users';

let db: AuthDb;
let codes: EmailCodeService;
let userId: number;

beforeEach(async () => {
	db = await createTestDb();
	codes = new EmailCodeService(db, 'test-code-secret');
	userId = (await new UserService(db).findOrCreate('ada@example.com')).id;
});

emailCodeConformance('kit', {
	attempts: Codes.ATTEMPTS,
	issue: (email, binding) => codes.issue(email, binding),
	maxLive: Codes.MAX_LIVE,
	async reset() {
		db = await createTestDb();
		codes = new EmailCodeService(db, 'test-code-secret');
		const users = new UserService(db);
		return {
			other: await users.findOrCreate('bob@example.com'),
			user: await users.findOrCreate('ada@example.com'),
		};
	},
	async stored() {
		return JSON.stringify(await db.select().from(authCodes));
	},
	ttlMs: Codes.TTL_MS,
	verify: (cookie, input, binding) => codes.verify(cookie, input, binding),
});

describe('kit code storage', () => {
	it('keeps a 64-character hex digest', async () => {
		await codes.issue('ada@example.com');
		const [row] = await db.select().from(authCodes);
		expect(row.codeHash).toMatch(/^[0-9a-f]{64}$/);
	});

	it('discards a code', async () => {
		const issued = await codes.issue('ada@example.com');
		await codes.discard(issued!.id);
		expect(await db.select().from(authCodes)).toHaveLength(0);
	});

	it('refuses a user code verified without naming the user', async () => {
		const issued = await codes.issue('ada@example.com', { purpose: 'reauth', userId });
		// @ts-expect-error -- a reauth code must be verified with its user
		const result = await codes.verify(issued!.cookie, issued!.code, { purpose: 'reauth' });
		expect(result).toEqual({ error: 'code_invalid', ok: false });
	});
});
