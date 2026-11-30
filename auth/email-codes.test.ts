import { beforeEach, describe, expect, it } from 'vitest';

import type { AuthDb } from './config';

import { createTestDb } from './__fixtures__/db';
import { Codes } from './codes';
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

async function issue() {
	const issued = await codes.issue('ada@example.com');
	return { code: issued!.code, cookie: issued!.cookie };
}

describe('sign-in codes', () => {
	it('works once, from the browser that asked', async () => {
		const { code, cookie } = await issue();
		expect(await codes.verify(cookie, code)).toEqual({
			email: 'ada@example.com',
			newEmail: null,
			ok: true,
		});
		expect(await codes.verify(cookie, code)).toEqual({ error: 'code_invalid', ok: false });
	});

	it('ignores case, spaces and dashes when typing', async () => {
		const { code, cookie } = await issue();
		const typed = `${code.slice(0, 3)}-${code.slice(3)}`.toLowerCase();
		expect(await codes.verify(cookie, ` ${typed} `)).toMatchObject({ ok: true });
	});

	it('does not work from another browser or without a cookie', async () => {
		const { code, cookie } = await issue();
		const [id] = cookie.split('.');
		expect(await codes.verify(`${id}.${'0'.repeat(64)}`, code)).toEqual({
			error: 'code_invalid',
			ok: false,
		});
		expect(await codes.verify(undefined, code)).toEqual({ error: 'code_expired', ok: false });
		expect(await codes.verify('garbage', code)).toEqual({ error: 'code_expired', ok: false });
	});

	it('expires', async () => {
		const { code, cookie } = await issue();
		const later = Date.now() + Codes.TTL_MS + 1;
		expect(await codes.verify(cookie, code, { now: later })).toEqual({
			error: 'code_expired',
			ok: false,
		});
	});

	it('locks after five wrong tries, even with the right code', async () => {
		const { code, cookie } = await issue();
		for (let i = 0; i < Codes.ATTEMPTS; i++) {
			expect(await codes.verify(cookie, 'AAAAAA')).toEqual({ error: 'code_invalid', ok: false });
		}
		expect(await codes.verify(cookie, code)).toEqual({ error: 'code_locked', ok: false });
		expect(await codes.verify(cookie, code)).toEqual({ error: 'code_invalid', ok: false });
	});

	it('counts parallel guesses against the same code', async () => {
		const { code, cookie } = await issue();
		const results = await Promise.all(
			Array.from({ length: 12 }, () => codes.verify(cookie, 'AAAAAA'))
		);
		expect(results.filter((r) => !r.ok && r.error === 'code_invalid')).toHaveLength(Codes.ATTEMPTS);
		expect(await codes.verify(cookie, code)).toMatchObject({ ok: false });
	});

	it('caps live codes per address and says so', async () => {
		for (let i = 0; i < Codes.MAX_LIVE; i++)
			expect(await codes.issue('ada@example.com')).not.toBeNull();
		expect(await codes.issue('ada@example.com')).toBeNull();
		expect(await codes.issue('bob@example.com')).not.toBeNull();
	});

	it('stores only digests, never the code', async () => {
		const { code } = await issue();
		const rows = await db.select().from(authCodes);
		expect(JSON.stringify(rows)).not.toContain(code);
		expect(rows[0].codeHash).toMatch(/^[0-9a-f]{64}$/);
	});

	it('discards a code', async () => {
		const issued = await codes.issue('ada@example.com');
		await codes.discard(issued!.id);
		expect(await db.select().from(authCodes)).toHaveLength(0);
	});
});

describe('codes bound to a user', () => {
	it('carries the new address of a change-email code', async () => {
		const issued = await codes.issue('ada@example.com', {
			newEmail: 'ada@new.example.com',
			purpose: 'change-email',
			userId,
		});
		expect(
			await codes.verify(issued!.cookie, issued!.code, { purpose: 'change-email', userId })
		).toEqual({ email: 'ada@example.com', newEmail: 'ada@new.example.com', ok: true });
	});

	it('does not work for another purpose, another user, or as a sign-in code', async () => {
		const issued = await codes.issue('ada@example.com', { purpose: 'reauth', userId });
		const { code, cookie } = issued!;
		const wrong = { error: 'code_invalid', ok: false };
		expect(await codes.verify(cookie, code, { purpose: 'change-email', userId })).toEqual(wrong);
		expect(await codes.verify(cookie, code, { purpose: 'reauth', userId: userId + 1 })).toEqual(
			wrong
		);
		expect(await codes.verify(cookie, code)).toEqual(wrong);
		expect(await codes.verify(cookie, code, { purpose: 'reauth', userId })).toMatchObject({
			ok: true,
		});
	});

	it('refuses a user code verified without naming the user', async () => {
		const issued = await codes.issue('ada@example.com', { purpose: 'reauth', userId });
		// @ts-expect-error -- a reauth code must be verified with its user
		const result = await codes.verify(issued!.cookie, issued!.code, { purpose: 'reauth' });
		expect(result).toEqual({ error: 'code_invalid', ok: false });
	});

	it('does not let a sign-in code stand in for a reauth code', async () => {
		const { code, cookie } = await issue();
		expect(await codes.verify(cookie, code, { purpose: 'reauth', userId })).toEqual({
			error: 'code_invalid',
			ok: false,
		});
	});

	it('counts live codes per purpose', async () => {
		for (let i = 0; i < Codes.MAX_LIVE; i++) {
			await codes.issue('ada@example.com', { purpose: 'reauth', userId });
		}
		expect(await codes.issue('ada@example.com', { purpose: 'reauth', userId })).toBeNull();
		expect(await codes.issue('ada@example.com')).not.toBeNull();
	});
});
