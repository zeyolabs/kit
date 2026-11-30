import { beforeEach, describe, expect, it } from 'vitest';

import { createTestDb } from '../__fixtures__/db';
import { UserService } from '../users';
import { SessionPolicy } from './session-policy';
import { SessionService } from './session-service';

const NOW = 1_800_000_000_000;
let sessions: SessionService;
let users: UserService;
let userId: number;

beforeEach(async () => {
	const db = await createTestDb();
	sessions = new SessionService(db);
	users = new UserService(db);
	userId = (await users.findOrCreate('ada@example.com')).id;
});

describe('validate', () => {
	it('returns a fresh session and its user', async () => {
		const { token } = await sessions.create(userId, NOW);
		const live = await sessions.validate(token, NOW + 1000);
		expect(live?.user).toMatchObject({ email: 'ada@example.com', id: userId });
		expect(live?.session.expiresAt).toBe(NOW + SessionPolicy.LIFETIME_MS);
	});

	it('rejects a forged secret, an expired session and a malformed cookie', async () => {
		const { id, token } = await sessions.create(userId, NOW);
		expect(await sessions.validate(`${id}.${'0'.repeat(64)}`, NOW)).toBeNull();
		expect(await sessions.validate(token, NOW + SessionPolicy.LIFETIME_MS)).toBeNull();
		expect(await sessions.validate('garbage', NOW)).toBeNull();
	});

	it('renews and deletes', async () => {
		const { id, token } = await sessions.create(userId, NOW);
		const later = NOW + SessionPolicy.LIFETIME_MS - 1000;
		expect(await sessions.renew(id, later)).toBe(later + SessionPolicy.LIFETIME_MS);
		expect(await sessions.validate(token, NOW + SessionPolicy.LIFETIME_MS + 1)).not.toBeNull();
		await sessions.delete(id);
		expect(await sessions.validate(token, NOW)).toBeNull();
	});
});

describe('session details', () => {
	it('records where a session started and lists it for its owner, newest use first', async () => {
		const first = await sessions.create(userId, NOW, {
			ipAddress: '203.0.113.7',
			userAgent: 'Firefox',
		});
		const second = await sessions.create(userId, NOW + 1000);
		await sessions.renew(first.id, NOW + 5000);
		const other = (await users.findOrCreate('bob@example.com')).id;
		await sessions.create(other, NOW);

		const listed = await sessions.list(userId, NOW + 6000);
		expect(listed.map((session) => session.id)).toEqual([first.id, second.id]);
		expect(listed[0]).toMatchObject({ ipAddress: '203.0.113.7', userAgent: 'Firefox' });
		expect(listed[1]).toMatchObject({ ipAddress: null, userAgent: null });
	});

	it('leaves expired sessions out of the list', async () => {
		await sessions.create(userId, NOW);
		expect(await sessions.list(userId, NOW + SessionPolicy.LIFETIME_MS + 1)).toEqual([]);
	});

	it('ends one session of the owner only, or all but the current one', async () => {
		const a = await sessions.create(userId, NOW);
		const b = await sessions.create(userId, NOW);
		const c = await sessions.create(userId, NOW);
		const other = (await users.findOrCreate('bob@example.com')).id;
		const theirs = await sessions.create(other, NOW);

		expect(await sessions.deleteForUser(userId, theirs.id)).toBe(false);
		expect(await sessions.deleteForUser(userId, a.id)).toBe(true);
		expect(await sessions.deleteOthers(userId, b.id)).toBe(1);
		expect(await sessions.validate(b.token, NOW)).not.toBeNull();
		expect(await sessions.validate(c.token, NOW)).toBeNull();
		expect(await sessions.validate(theirs.token, NOW)).not.toBeNull();
	});

	it('is fresh after signing in and again after confirming', async () => {
		const { id, token } = await sessions.create(userId, NOW);
		const read = async (at: number) => (await sessions.validate(token, at))!.session;
		const stale = NOW + SessionPolicy.REAUTH_WINDOW_MS + 1;
		expect(SessionPolicy.isFresh(await read(NOW + 1000), stale)).toBe(false);

		await sessions.markReauthenticated(id, stale);
		expect(SessionPolicy.isFresh(await read(stale), stale + 1000)).toBe(true);
	});
});
