import { beforeEach, describe, expect, it } from 'vitest';

import type { AuthDb } from './config';

import { FakeTurnstileClient } from '../cloudflare/turnstile/testing';
import { FakeMailClient } from '../email/testing';
import { createTestDb } from './__fixtures__/db';
import { Auth } from './config';
import { authCodes } from './schema';
import { SignInService } from './sign-in';

let db: AuthDb;
let signIn: SignInService;
let userId: number;
const NOW = 1_800_000_000_000;

beforeEach(async () => {
	db = await createTestDb();
	signIn = new SignInService(db);
	userId = (await signIn.findOrCreateUser('ada@example.com')).id;
});

describe('SignInService.splitToken', () => {
	it('splits id.secret and rejects anything else', () => {
		expect(SignInService.splitToken('a.b')).toEqual({ id: 'a', secret: 'b' });
		expect(SignInService.splitToken('a')).toBeNull();
		expect(SignInService.splitToken('a.b.c')).toBeNull();
		expect(SignInService.splitToken('.b')).toBeNull();
	});
});

describe('sessions', () => {
	it('validates a fresh session and returns its user', async () => {
		const { token } = await signIn.createSession(userId, NOW);
		const live = await signIn.validateSession(token, NOW + 1000);
		expect(live?.user).toMatchObject({ email: 'ada@example.com', id: userId });
		expect(live?.session.expiresAt).toBe(NOW + SignInService.SESSION_LIFETIME_MS);
	});

	it('rejects a forged secret', async () => {
		const { id } = await signIn.createSession(userId, NOW);
		expect(await signIn.validateSession(`${id}.${'0'.repeat(64)}`, NOW)).toBeNull();
	});

	it('rejects an expired session', async () => {
		const { token } = await signIn.createSession(userId, NOW);
		expect(await signIn.validateSession(token, NOW + SignInService.SESSION_LIFETIME_MS)).toBeNull();
	});

	it('renews and deletes', async () => {
		const { id, token } = await signIn.createSession(userId, NOW);
		const later = NOW + SignInService.SESSION_LIFETIME_MS - 1000;
		expect(await signIn.renewSession(id, later)).toBe(later + SignInService.SESSION_LIFETIME_MS);
		expect(
			await signIn.validateSession(token, NOW + SignInService.SESSION_LIFETIME_MS + 1)
		).not.toBeNull();
		await signIn.deleteSession(id);
		expect(await signIn.validateSession(token, NOW)).toBeNull();
	});
});

describe('SignInService.needsRenewal', () => {
	it('renews only in the second half of the lifetime', () => {
		expect(SignInService.needsRenewal(NOW + SignInService.SESSION_LIFETIME_MS, NOW)).toBe(false);
		expect(SignInService.needsRenewal(NOW + SignInService.SESSION_RENEW_BELOW_MS - 1, NOW)).toBe(
			true
		);
	});
});

describe('users', () => {
	it('creates a user once per email, case-insensitively', async () => {
		const first = await signIn.findOrCreateUser('Ada@Example.com');
		const again = await signIn.findOrCreateUser('ada@example.com');
		expect(again.id).toBe(first.id);
		expect(first).toMatchObject({ email: 'ada@example.com', name: 'ada' });
	});
});

describe('email codes', () => {
	let mail: FakeMailClient;

	beforeEach(() => {
		mail = new FakeMailClient();
		Auth.configure({
			accounts: { memberPermissions: [], permissions: [] },
			appName: 'Example',
			codeSecret: () => 'test-code-secret',
			db: () => db,
			email: () => mail,
			emailBrand: {
				accent: '#000000',
				accentDark: '#000000',
				accentSoft: '#eeeeee',
				name: 'Example',
				supportEmail: 'help@example.com',
			},
			emailFrom: 'noreply@example.com',
			isAllowed: (email) => email.endsWith('@example.com'),
		});
	});

	const request = (over: Partial<Parameters<SignInService['requestCode']>[0]> = {}) => ({
		accessEmail: null,
		email: 'ada@example.com',
		hostname: 'app.example.com',
		ip: '203.0.113.7',
		turnstileToken: 'tok',
		...over,
	});
	const sentCode = (i = 0) => /^[A-Z2-9]{6}$/m.exec(mail.sent[i].text!)![0];

	async function issue() {
		const result = await signIn.requestCode(request());
		return { code: sentCode(mail.sent.length - 1), cookie: result.cookie! };
	}

	it('emails a code and signs in once with the cookie of the browser that asked', async () => {
		const { code, cookie } = await issue();
		expect(mail.sent[0]).toMatchObject({
			subject: 'Your Example sign-in code',
			to: 'ada@example.com',
		});
		expect(await signIn.verifyCode(cookie, code)).toEqual({
			email: 'ada@example.com',
			newEmail: null,
			ok: true,
		});
		expect(await signIn.verifyCode(cookie, code)).toEqual({ error: 'code_invalid', ok: false });
	});

	it('ignores case, spaces and dashes when typing', async () => {
		const { code, cookie } = await issue();
		const typed = `${code.slice(0, 3)}-${code.slice(3)}`.toLowerCase();
		expect(await signIn.verifyCode(cookie, ` ${typed} `)).toMatchObject({ ok: true });
	});

	it('does not work from another browser or without a cookie', async () => {
		const { code, cookie } = await issue();
		const [id] = cookie.split('.');
		expect(await signIn.verifyCode(`${id}.${'0'.repeat(64)}`, code)).toEqual({
			error: 'code_invalid',
			ok: false,
		});
		expect(await signIn.verifyCode(undefined, code)).toEqual({ error: 'code_expired', ok: false });
		expect(await signIn.verifyCode('garbage', code)).toEqual({ error: 'code_expired', ok: false });
	});

	it('expires', async () => {
		const { code, cookie } = await issue();
		const later = Date.now() + SignInService.CODE_TTL_MS + 1;
		expect(await signIn.verifyCode(cookie, code, { now: later })).toEqual({
			error: 'code_expired',
			ok: false,
		});
	});

	it('locks after five wrong tries, even with the right code', async () => {
		const { code, cookie } = await issue();
		for (let i = 0; i < SignInService.CODE_ATTEMPTS; i++) {
			expect(await signIn.verifyCode(cookie, 'AAAAAA')).toEqual({
				error: 'code_invalid',
				ok: false,
			});
		}
		expect(await signIn.verifyCode(cookie, code)).toEqual({ error: 'code_locked', ok: false });
		expect(await signIn.verifyCode(cookie, code)).toEqual({ error: 'code_invalid', ok: false });
	});

	it('counts parallel guesses against the same code', async () => {
		const { code, cookie } = await issue();
		const results = await Promise.all(
			Array.from({ length: 12 }, () => signIn.verifyCode(cookie, 'AAAAAA'))
		);
		expect(results.filter((r) => !r.ok && r.error === 'code_invalid')).toHaveLength(
			SignInService.CODE_ATTEMPTS
		);
		expect(await signIn.verifyCode(cookie, code)).toMatchObject({ ok: false });
	});

	it('gives an email that may not sign in a cookie and no email, answering like a wrong code', async () => {
		const result = await signIn.requestCode(request({ email: 'eve@evil.com' }));
		expect(result).toMatchObject({ error: null, sent: true });
		expect(result.cookie).toMatch(/^[0-9a-f]+\.[0-9a-f]+$/);
		expect(mail.sent).toHaveLength(0);
		expect(await signIn.verifyCode(result.cookie!, 'ABCDEF')).toEqual({
			error: 'code_invalid',
			ok: false,
		});
	});

	it('caps live codes per address without issuing a new cookie', async () => {
		for (let i = 0; i < SignInService.MAX_LIVE_CODES; i++) await signIn.requestCode(request());
		const capped = await signIn.requestCode(request());
		expect(capped).toEqual({ cookie: null, error: null, sent: true });
		expect(mail.sent).toHaveLength(SignInService.MAX_LIVE_CODES);
	});

	it('asks Turnstile first and stops on a failed check', async () => {
		const service = new SignInService(db, new FakeTurnstileClient(false));
		expect(await service.requestCode(request())).toEqual({
			cookie: null,
			error: 'bot',
			sent: false,
		});
		expect(mail.sent).toHaveLength(0);
	});

	it('refuses a different email than the Access identity, and a bad address', async () => {
		expect(await signIn.requestCode(request({ accessEmail: 'bob@example.com' }))).toMatchObject({
			error: 'mismatch',
		});
		expect(await signIn.requestCode(request({ email: 'nope' }))).toMatchObject({ error: 'send' });
	});

	it('drops the code when the email cannot be sent', async () => {
		mail.deliver = () => Promise.reject(new Error('ses down'));
		expect(await signIn.requestCode(request())).toEqual({
			cookie: null,
			error: 'send',
			sent: false,
		});
		const rows = await db.select().from((await import('./schema')).authCodes);
		expect(rows).toHaveLength(0);
	});

	it('needs a codeSecret', async () => {
		Auth.configure({ ...Auth.config(), codeSecret: undefined });
		await expect(signIn.issueCode('ada@example.com')).rejects.toThrow('codeSecret');
	});

	it('stores only digests, never the code', async () => {
		const { code } = await issue();
		const rows = await db.select().from((await import('./schema')).authCodes);
		expect(JSON.stringify(rows)).not.toContain(code);
		expect(rows[0].codeHash).toMatch(/^[0-9a-f]{64}$/);
	});
});

describe('session details', () => {
	it('records where a session started and lists it for its owner, newest use first', async () => {
		const first = await signIn.createSession(userId, NOW, {
			ipAddress: '203.0.113.7',
			userAgent: 'Firefox',
		});
		const second = await signIn.createSession(userId, NOW + 1000);
		await signIn.renewSession(first.id, NOW + 5000);
		const other = (await signIn.findOrCreateUser('bob@example.com')).id;
		await signIn.createSession(other, NOW);

		const listed = await signIn.listSessions(userId, NOW + 6000);
		expect(listed.map((session) => session.id)).toEqual([first.id, second.id]);
		expect(listed[0]).toMatchObject({ ipAddress: '203.0.113.7', userAgent: 'Firefox' });
		expect(listed[1]).toMatchObject({ ipAddress: null, userAgent: null });
	});

	it('leaves expired sessions out of the list', async () => {
		await signIn.createSession(userId, NOW);
		const later = NOW + SignInService.SESSION_LIFETIME_MS + 1;
		expect(await signIn.listSessions(userId, later)).toEqual([]);
	});

	it('ends one session of the owner only, or all but the current one', async () => {
		const a = await signIn.createSession(userId, NOW);
		const b = await signIn.createSession(userId, NOW);
		const c = await signIn.createSession(userId, NOW);
		const other = (await signIn.findOrCreateUser('bob@example.com')).id;
		const theirs = await signIn.createSession(other, NOW);

		expect(await signIn.deleteUserSession(userId, theirs.id)).toBe(false);
		expect(await signIn.deleteUserSession(userId, a.id)).toBe(true);
		expect(await signIn.deleteOtherSessions(userId, b.id)).toBe(1);
		expect(await signIn.validateSession(b.token, NOW)).not.toBeNull();
		expect(await signIn.validateSession(c.token, NOW)).toBeNull();
		expect(await signIn.validateSession(theirs.token, NOW)).not.toBeNull();
	});

	it('is fresh for 15 minutes after signing in or confirming again', async () => {
		const { id, token } = await signIn.createSession(userId, NOW);
		const read = async (at: number) => (await signIn.validateSession(token, at))!.session;
		expect(
			SignInService.isFresh(await read(NOW + 1000), NOW + SignInService.REAUTH_WINDOW_MS)
		).toBe(true);
		expect(
			SignInService.isFresh(await read(NOW + 1000), NOW + SignInService.REAUTH_WINDOW_MS + 1)
		).toBe(false);

		const later = NOW + 60 * 60 * 1000;
		await signIn.markReauthenticated(id, later);
		expect(SignInService.isFresh(await read(later), later + 1000)).toBe(true);
	});

	it('treats a session from before the column existed as not fresh', () => {
		expect(SignInService.isFresh({ reauthenticatedAt: 0 }, NOW)).toBe(false);
	});
});

describe('codes for a signed-in user', () => {
	let mail: FakeMailClient;

	beforeEach(() => {
		mail = new FakeMailClient();
		Auth.configure({
			accounts: { memberPermissions: [], permissions: [] },
			appName: 'Example',
			codeSecret: () => 'test-code-secret',
			db: () => db,
			email: () => mail,
			emailBrand: {
				accent: '#000000',
				accentDark: '#000000',
				accentSoft: '#eeeeee',
				name: 'Example',
				supportEmail: 'help@example.com',
			},
			emailFrom: 'noreply@example.com',
			isAllowed: () => true,
		});
	});

	const codeIn = (i = 0) => /^[A-Z2-9]{6}$/m.exec(mail.sent[i].text!)![0];

	it('confirms it is them with a code sent to their address', async () => {
		const { cookie } = await signIn.requestUserCode({
			email: 'ada@example.com',
			purpose: 'reauth',
			userId,
		});
		expect(mail.sent[0]).toMatchObject({
			subject: 'Your Example confirmation code',
			to: 'ada@example.com',
		});
		expect(await signIn.verifyCode(cookie!, codeIn(), { purpose: 'reauth', userId })).toEqual({
			email: 'ada@example.com',
			newEmail: null,
			ok: true,
		});
	});

	it('sends a change-email code to the new address and returns it on success', async () => {
		const { cookie } = await signIn.requestUserCode({
			email: 'ada@example.com',
			newEmail: 'ada@new.example.com',
			purpose: 'change-email',
			userId,
		});
		expect(mail.sent[0]).toMatchObject({ to: 'ada@new.example.com' });
		expect(mail.sent[0].subject).toBe('Confirm your new Example email');
		expect(
			await signIn.verifyCode(cookie!, codeIn(), { purpose: 'change-email', userId })
		).toMatchObject({
			email: 'ada@example.com',
			newEmail: 'ada@new.example.com',
			ok: true,
		});
	});

	it('does not work for another purpose, another user, or as a sign-in code', async () => {
		const { cookie } = await signIn.requestUserCode({
			email: 'ada@example.com',
			purpose: 'reauth',
			userId,
		});
		const code = codeIn();
		const wrong = { error: 'code_invalid', ok: false };
		expect(await signIn.verifyCode(cookie!, code, { purpose: 'change-email', userId })).toEqual(
			wrong
		);
		expect(
			await signIn.verifyCode(cookie!, code, { purpose: 'reauth', userId: userId + 1 })
		).toEqual(wrong);
		expect(await signIn.verifyCode(cookie!, code)).toEqual(wrong);
		expect(await signIn.verifyCode(cookie!, code, { purpose: 'reauth', userId })).toMatchObject({
			ok: true,
		});
	});

	it('refuses a user code verified without naming the user', async () => {
		const { cookie } = await signIn.requestUserCode({
			email: 'ada@example.com',
			purpose: 'reauth',
			userId,
		});
		const code = codeIn();
		// @ts-expect-error -- a reauth code must be verified with its user
		const result = await signIn.verifyCode(cookie!, code, { purpose: 'reauth' });
		expect(result).toEqual({ error: 'code_invalid', ok: false });
	});

	it('does not let a sign-in code stand in for a reauth code', async () => {
		const result = await signIn.requestCode({
			accessEmail: null,
			email: 'ada@example.com',
			hostname: 'app.example.com',
			ip: null,
			turnstileToken: 'tok',
		});
		expect(
			await signIn.verifyCode(result.cookie!, codeIn(), { purpose: 'reauth', userId })
		).toEqual({ error: 'code_invalid', ok: false });
	});

	it('counts live codes per purpose and reports when the limit is hit', async () => {
		for (let i = 0; i < SignInService.MAX_LIVE_CODES; i++) {
			await signIn.requestUserCode({ email: 'ada@example.com', purpose: 'reauth', userId });
		}
		expect(
			await signIn.requestUserCode({ email: 'ada@example.com', purpose: 'reauth', userId })
		).toEqual({
			cookie: null,
			error: 'limited',
		});
		expect(
			(
				await signIn.requestUserCode({
					email: 'ada@example.com',
					newEmail: 'x@y.com',
					purpose: 'change-email',
					userId,
				})
			).error
		).toBeNull();
	});

	it('drops the code when it cannot be sent', async () => {
		mail.deliver = () => Promise.reject(new Error('ses down'));
		expect(
			await signIn.requestUserCode({ email: 'ada@example.com', purpose: 'reauth', userId })
		).toEqual({
			cookie: null,
			error: 'send',
		});
		expect(await db.select().from(authCodes)).toHaveLength(0);
	});
});
