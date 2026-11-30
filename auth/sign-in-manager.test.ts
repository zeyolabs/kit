import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AuthDb } from './config';
import type { SignInDeps } from './sign-in-manager';

import { FakeTurnstileClient } from '../cloudflare/turnstile/testing';
import { FakeMailClient } from '../email/testing';
import { createTestDb } from './__fixtures__/db';
import { Codes } from './codes';
import { authCodes } from './schema';
import { SessionPolicy } from './sessions/session-policy';
import { SessionService } from './sessions/session-service';
import { SignInManager } from './sign-in-manager';
import { UserService } from './users';

const BRAND = {
	accent: '#000000',
	accentDark: '#000000',
	accentSoft: '#eeeeee',
	name: 'Example',
	supportEmail: 'help@example.com',
};
const NOW = 1_800_000_000_000;

let db: AuthDb;
let mail: FakeMailClient;
let userId: number;

beforeEach(async () => {
	db = await createTestDb();
	mail = new FakeMailClient();
	userId = (await new UserService(db).findOrCreate('ada@example.com')).id;
});

const deps = (over: Partial<SignInDeps> = {}): SignInDeps => ({
	brand: BRAND,
	codeSecret: () => 'test-code-secret',
	db,
	from: 'noreply@example.com',
	isAllowed: (email) => email.endsWith('@example.com'),
	mail: () => mail,
	turnstile: () => null,
	...over,
});
const manager = (over: Partial<SignInDeps> = {}) => new SignInManager(deps(over));
const codeIn = (i = 0) => /^[A-Z2-9]{6}$/m.exec(mail.sent[i].text!)![0];
const request = (over: Partial<Parameters<SignInManager['requestCode']>[0]> = {}) => ({
	accessEmail: null,
	email: 'ada@example.com',
	hostname: 'app.example.com',
	ip: '203.0.113.7',
	turnstileToken: 'tok',
	...over,
});

describe('requestCode', () => {
	it('emails a code without Turnstile', async () => {
		const result = await manager().requestCode(request());
		expect(result).toMatchObject({ error: null, sent: true });
		expect(result.cookie).toMatch(/^[0-9a-f]+\.[0-9a-f]+$/);
		expect(mail.sent[0]).toMatchObject({
			from: 'noreply@example.com',
			subject: 'Your Example sign-in code',
			to: 'ada@example.com',
		});
	});

	it('asks Turnstile first, with the host, address and token', async () => {
		const turnstile = new FakeTurnstileClient();
		await manager({ turnstile: () => turnstile }).requestCode(request());
		expect(turnstile.checks).toEqual([
			{ action: 'sign-in', hostname: 'app.example.com', ip: '203.0.113.7', token: 'tok' },
		]);
		expect(mail.sent).toHaveLength(1);
	});

	it('stops at a failed bot check before any email', async () => {
		const result = await manager({ turnstile: () => new FakeTurnstileClient(false) }).requestCode(
			request()
		);
		expect(result).toEqual({ cookie: null, error: 'bot', sent: false });
		expect(mail.sent).toHaveLength(0);
	});

	it('answers an email that may not sign in like a known one, without sending', async () => {
		const m = manager();
		const result = await m.requestCode(request({ email: 'eve@evil.com' }));
		expect(result).toMatchObject({ error: null, sent: true });
		expect(mail.sent).toHaveLength(0);
		expect(await m.signInWithCode(result.cookie!, 'ABCDEF', { accessEmail: null })).toEqual({
			error: 'code_invalid',
			ok: false,
		});
	});

	it('refuses a different email than the Access identity, and a bad address', async () => {
		expect(await manager().requestCode(request({ accessEmail: 'bob@example.com' }))).toMatchObject({
			error: 'mismatch',
		});
		expect(await manager().requestCode(request({ email: 'nope' }))).toMatchObject({
			error: 'send',
		});
	});

	it('caps live codes per address without issuing a new cookie', async () => {
		for (let i = 0; i < Codes.MAX_LIVE; i++) await manager().requestCode(request());
		expect(await manager().requestCode(request())).toEqual({
			cookie: null,
			error: null,
			sent: true,
		});
		expect(mail.sent).toHaveLength(Codes.MAX_LIVE);
	});

	it('drops the code when the email cannot be sent', async () => {
		mail.deliver = () => Promise.reject(new Error('ses down'));
		expect(await manager().requestCode(request())).toEqual({
			cookie: null,
			error: 'send',
			sent: false,
		});
		expect(await db.select().from(authCodes)).toHaveLength(0);
	});
});

describe('confirmCode', () => {
	it('returns the user without starting a session, and uses the code up', async () => {
		const m = manager();
		const { cookie } = await m.requestCode(request({ email: 'ada@example.com' }));
		const code = codeIn(mail.sent.length - 1);
		const result = await m.confirmCode(cookie!, code, null);
		expect(result).toMatchObject({ ok: true, user: { email: 'ada@example.com' } });
		if (!result.ok) return;
		expect(await new SessionService(db).list(result.user.id)).toEqual([]);
		expect(await m.confirmCode(cookie!, code, null)).toMatchObject({ error: 'code_invalid' });
	});

	it('refuses an address that may no longer sign in', async () => {
		const { cookie } = await manager().requestCode(request());
		const code = codeIn(mail.sent.length - 1);
		expect(await manager({ isAllowed: () => false }).confirmCode(cookie!, code, null)).toEqual({
			error: 'not_allowed',
			ok: false,
		});
	});
});

describe('signInWithCode', () => {
	async function codeFor(m: SignInManager, email = 'ada@example.com') {
		const { cookie } = await m.requestCode(request({ email }));
		return { code: codeIn(mail.sent.length - 1), cookie: cookie! };
	}

	it('starts a session that records where it came from, and creates the user once', async () => {
		const m = manager();
		const { code, cookie } = await codeFor(m, 'new@example.com');
		const result = await m.signInWithCode(cookie, code, {
			accessEmail: null,
			meta: { ipAddress: '203.0.113.7', userAgent: 'Firefox' },
		});
		expect(result).toMatchObject({ ok: true, user: { email: 'new@example.com' } });
		if (!result.ok) return;
		const sessions = new SessionService(db);
		expect((await sessions.validate(result.session.token))?.user.email).toBe('new@example.com');
		expect(await sessions.list(result.user.id)).toMatchObject([
			{ ipAddress: '203.0.113.7', userAgent: 'Firefox' },
		]);
	});

	it('runs onSignIn with the user', async () => {
		const onSignIn = vi.fn(async () => {});
		const m = manager({ onSignIn });
		const { code, cookie } = await codeFor(m);
		await m.signInWithCode(cookie, code, { accessEmail: null });
		expect(onSignIn).toHaveBeenCalledWith(expect.objectContaining({ email: 'ada@example.com' }));
	});

	it('refuses an address that may no longer sign in, after using the code up', async () => {
		const { code, cookie } = await codeFor(manager());
		const stricter = manager({ isAllowed: () => false });
		expect(await stricter.signInWithCode(cookie, code, { accessEmail: null })).toEqual({
			error: 'not_allowed',
			ok: false,
		});
		expect(await manager().signInWithCode(cookie, code, { accessEmail: null })).toMatchObject({
			error: 'code_invalid',
		});
	});

	it('refuses a different email than the Access identity', async () => {
		const { code, cookie } = await codeFor(manager());
		expect(
			await manager().signInWithCode(cookie, code, { accessEmail: 'bob@example.com' })
		).toEqual({ error: 'mismatch', ok: false });
	});

	it('reports a wrong code and a missing cookie', async () => {
		const m = manager();
		const { cookie } = await codeFor(m);
		expect(await m.signInWithCode(cookie, 'AAAAAA', { accessEmail: null })).toEqual({
			error: 'code_invalid',
			ok: false,
		});
		expect(await m.signInWithCode(undefined, 'AAAAAA', { accessEmail: null })).toEqual({
			error: 'code_expired',
			ok: false,
		});
	});
});

describe('codes for a signed-in user', () => {
	it('confirms it is them with a code sent to their address', async () => {
		const m = manager();
		const { cookie } = await m.requestUserCode({
			email: 'ada@example.com',
			purpose: 'reauth',
			userId,
		});
		expect(mail.sent[0]).toMatchObject({
			subject: 'Your Example confirmation code',
			to: 'ada@example.com',
		});
		expect(await m.verifyUserCode(cookie!, codeIn(), { purpose: 'reauth', userId })).toEqual({
			email: 'ada@example.com',
			newEmail: null,
			ok: true,
		});
	});

	it('sends a change-email code to the new address and returns it on success', async () => {
		const m = manager();
		const { cookie } = await m.requestUserCode({
			email: 'ada@example.com',
			newEmail: 'ada@new.example.com',
			purpose: 'change-email',
			userId,
		});
		expect(mail.sent[0]).toMatchObject({
			subject: 'Confirm your new Example email',
			to: 'ada@new.example.com',
		});
		expect(
			await m.verifyUserCode(cookie!, codeIn(), { purpose: 'change-email', userId })
		).toMatchObject({
			email: 'ada@example.com',
			newEmail: 'ada@new.example.com',
			ok: true,
		});
	});

	it('reports when the limit is hit, per purpose', async () => {
		const m = manager();
		for (let i = 0; i < Codes.MAX_LIVE; i++) {
			await m.requestUserCode({ email: 'ada@example.com', purpose: 'reauth', userId });
		}
		expect(
			await m.requestUserCode({ email: 'ada@example.com', purpose: 'reauth', userId })
		).toEqual({
			cookie: null,
			error: 'limited',
		});
		const other = await m.requestUserCode({
			email: 'ada@example.com',
			newEmail: 'x@y.com',
			purpose: 'change-email',
			userId,
		});
		expect(other.error).toBeNull();
	});

	it('drops the code when it cannot be sent', async () => {
		mail.deliver = () => Promise.reject(new Error('ses down'));
		expect(
			await manager().requestUserCode({ email: 'ada@example.com', purpose: 'reauth', userId })
		).toEqual({ cookie: null, error: 'send' });
		expect(await db.select().from(authCodes)).toHaveLength(0);
	});
});

describe('authenticate', () => {
	async function login() {
		return new SessionService(db).create(userId, Date.now());
	}

	it('returns the session and its user', async () => {
		const { token } = await login();
		const live = await manager().authenticate(token, null);
		expect(live).toMatchObject({ renewedExpiresAt: null, user: { email: 'ada@example.com' } });
	});

	it('renews a session in the second half of its life', async () => {
		const sessions = new SessionService(db);
		const old = Date.now() - SessionPolicy.LIFETIME_MS * 0.6;
		const { token } = await sessions.create(userId, old);
		const live = await manager().authenticate(token, null);
		expect(live?.renewedExpiresAt).toBeGreaterThan(Date.now());
		expect(live?.session.expiresAt).toBe(live?.renewedExpiresAt);
	});

	it('ends the session of a user who may no longer sign in', async () => {
		const { token } = await login();
		expect(await manager({ isAllowed: () => false }).authenticate(token, null)).toBeNull();
		expect(await new SessionService(db).validate(token)).toBeNull();
	});

	it('refuses a session whose email differs from the Access identity', async () => {
		const { token } = await login();
		expect(await manager().authenticate(token, 'bob@example.com')).toBeNull();
	});

	it('needs no mail client, secret or Turnstile to read a session', async () => {
		const { token } = await login();
		const untouched = () => {
			throw new Error('should not be built just to read a session');
		};
		const live = await manager({
			codeSecret: untouched,
			mail: untouched,
			turnstile: untouched,
		}).authenticate(token, null);
		expect(live?.user.email).toBe('ada@example.com');
	});

	it('answers null for an unknown cookie', async () => {
		expect(await manager().authenticate('a.b', null)).toBeNull();
	});
});

describe('session and passkey passthroughs', () => {
	it('lists, ends one and ends the others', async () => {
		const sessions = new SessionService(db);
		const a = await sessions.create(userId, NOW);
		const b = await sessions.create(userId, NOW);
		const m = manager();
		expect(await m.listSessions(userId)).toHaveLength(2);
		expect(await m.endOtherSessions(userId, a.id)).toBe(1);
		expect(await m.endUserSession(userId, a.id)).toBe(true);
		expect(await sessions.validate(b.token, NOW)).toBeNull();
	});

	it('marks a session as having just confirmed it is them', async () => {
		const sessions = new SessionService(db);
		const { id, token } = await sessions.create(
			userId,
			Date.now() - SessionPolicy.REAUTH_WINDOW_MS * 2
		);
		await manager().markReauthenticated(id);
		expect(SessionPolicy.isFresh((await sessions.validate(token))!.session)).toBe(true);
	});
});
