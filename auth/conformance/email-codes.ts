import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Behaviour every app's emailed sign-in codes must have (docs/auth.md, principles 1 to 5). The app
// implements the adapter over its own tables; nothing here knows its schema.

export type CodeUser = { email: string; id: number | string };

export type CodeBinding =
	| { newEmail?: string; purpose: 'change-email'; userId: CodeUser['id'] }
	| { purpose: 'reauth'; userId: CodeUser['id'] }
	| { purpose?: 'sign-in' };

export type CodeVerdict =
	| { email: string; newEmail: null | string; ok: true }
	| { error: 'code_expired' | 'code_invalid' | 'code_locked'; ok: false };

export type EmailCodeAdapter = {
	/** Wrong guesses one code survives. */
	attempts: number;
	/** `null` when the address already has `maxLive` live codes for that purpose. */
	issue(email: string, binding?: CodeBinding): Promise<null | { code: string; cookie: string }>;
	maxLive: number;
	/** Empty code store, plus two users that exist. Runs before every test. */
	reset(): Promise<{ other: CodeUser; user: CodeUser }>;
	/** Everything the app saved for codes, as one string (a JSON dump of its rows). */
	stored(): Promise<string>;
	ttlMs: number;
	verify(cookie: string | undefined, input: string, binding?: CodeBinding): Promise<CodeVerdict>;
};

const invalid = { error: 'code_invalid', ok: false };

export function emailCodeConformance(name: string, adapter: EmailCodeAdapter): void {
	describe(`${name}: emailed codes`, () => {
		let user: CodeUser;
		let other: CodeUser;

		beforeEach(async () => {
			({ other, user } = await adapter.reset());
		});

		afterEach(() => {
			vi.useRealTimers();
		});

		async function issue(binding?: CodeBinding) {
			const issued = await adapter.issue(user.email, binding);
			if (!issued) throw new Error('a code should have been issued');
			return issued;
		}

		it('works once, from the browser that asked', async () => {
			const { code, cookie } = await issue();
			expect(await adapter.verify(cookie, code)).toEqual({
				email: user.email,
				newEmail: null,
				ok: true,
			});
			expect(await adapter.verify(cookie, code)).toEqual(invalid);
		});

		it('ignores case, spaces and dashes when typing', async () => {
			const { code, cookie } = await issue();
			const typed = `${code.slice(0, 3)}-${code.slice(3)}`.toLowerCase();
			expect(await adapter.verify(cookie, ` ${typed} `)).toMatchObject({ ok: true });
		});

		it('does not work from another browser or without a cookie', async () => {
			const { code, cookie } = await issue();
			const [id] = cookie.split('.');
			expect(await adapter.verify(`${id}.${'0'.repeat(64)}`, code)).toEqual(invalid);
			expect(await adapter.verify(undefined, code)).toMatchObject({ ok: false });
			expect(await adapter.verify('garbage', code)).toMatchObject({ ok: false });
		});

		it('expires', async () => {
			const { code, cookie } = await issue();
			vi.useFakeTimers({ toFake: ['Date'] });
			vi.setSystemTime(Date.now() + adapter.ttlMs + 1);
			expect(await adapter.verify(cookie, code)).toEqual({ error: 'code_expired', ok: false });
		});

		it('locks after its wrong tries, even for the right code', async () => {
			const { code, cookie } = await issue();
			for (let i = 0; i < adapter.attempts; i++) {
				expect(await adapter.verify(cookie, 'AAAAAA')).toEqual(invalid);
			}
			expect(await adapter.verify(cookie, code)).toEqual({ error: 'code_locked', ok: false });
			expect(await adapter.verify(cookie, code)).toEqual(invalid);
		});

		it('counts parallel guesses against the same code', async () => {
			const { code, cookie } = await issue();
			const results = await Promise.all(
				Array.from({ length: adapter.attempts * 2 + 2 }, () => adapter.verify(cookie, 'AAAAAA'))
			);
			expect(results.filter((r) => !r.ok && r.error === 'code_invalid')).toHaveLength(
				adapter.attempts
			);
			expect(await adapter.verify(cookie, code)).toMatchObject({ ok: false });
		});

		it('caps live codes per address and purpose, and says so', async () => {
			for (let i = 0; i < adapter.maxLive; i++) await issue();
			expect(await adapter.issue(user.email)).toBeNull();
			expect(await adapter.issue(other.email)).not.toBeNull();
			const reauth = { purpose: 'reauth', userId: user.id } as const;
			expect(await adapter.issue(user.email, reauth)).not.toBeNull();
		});

		it('stores neither the code nor the cookie secret', async () => {
			const { code, cookie } = await issue();
			const stored = await adapter.stored();
			expect(stored).not.toContain(code);
			expect(stored).not.toContain(cookie.split('.')[1]);
		});

		it('carries the new address of a change-email code', async () => {
			const binding = {
				newEmail: 'new@example.com',
				purpose: 'change-email',
				userId: user.id,
			} as const;
			const { code, cookie } = await issue(binding);
			expect(await adapter.verify(cookie, code, binding)).toEqual({
				email: user.email,
				newEmail: 'new@example.com',
				ok: true,
			});
		});

		it('does not work for another purpose, another user, or as a sign-in code', async () => {
			const reauth = { purpose: 'reauth', userId: user.id } as const;
			const { code, cookie } = await issue(reauth);
			const change = { purpose: 'change-email', userId: user.id } as const;
			expect(await adapter.verify(cookie, code, change)).toEqual(invalid);
			expect(await adapter.verify(cookie, code, { purpose: 'reauth', userId: other.id })).toEqual(
				invalid
			);
			expect(await adapter.verify(cookie, code)).toEqual(invalid);
			expect(await adapter.verify(cookie, code, reauth)).toMatchObject({ ok: true });
		});

		it('does not let a sign-in code stand in for a reauth code', async () => {
			const { code, cookie } = await issue();
			expect(await adapter.verify(cookie, code, { purpose: 'reauth', userId: user.id })).toEqual(
				invalid
			);
		});
	});
}
