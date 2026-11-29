import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { binding, EnvStore } from './env';

const ORIGINAL_ENV = { ...process.env };

const env = EnvStore.define({
	bindings: { DB: binding<{ prepare(): void }>() },
	secrets: ['MONITOR_RL_BYPASS', 'TURNSTILE_SECRET_KEY'],
	vars: ['AWS_REGION'],
});

beforeEach(() => {
	EnvStore.resetForTests();
});

afterEach(() => {
	process.env = { ...ORIGINAL_ENV };
});

describe('EnvStore.secret()', () => {
	it('reads defined secrets, vars and bindings as typed properties', async () => {
		const db = { prepare() {} };
		await EnvStore.resolve({
			AWS_REGION: 'eu-west-2',
			DB: db,
			TURNSTILE_SECRET_KEY: { get: async () => 'store-secret' },
		});
		expect(env.TURNSTILE_SECRET_KEY).toBe('store-secret');
		expect(env.AWS_REGION).toBe('eu-west-2');
		expect(env.DB).toBe(db);
		expect(() => env.MONITOR_RL_BYPASS).toThrow('not configured');
		// @ts-expect-error -- not a defined name
		void env.UNDEFINED_NAME;
	});

	it('extends a base env with more names, keeping the base typed', async () => {
		const app = env.extend({ bindings: { IMAGES: binding<{ put(): void }>() }, vars: ['ORIGIN'] });
		const images = { put() {} };
		await EnvStore.resolve({ AWS_REGION: 'eu-west-2', IMAGES: images, ORIGIN: 'https://a.com' });
		expect(app.AWS_REGION).toBe('eu-west-2');
		expect(app.ORIGIN).toBe('https://a.com');
		expect(app.IMAGES).toBe(images);
		expect(() => env.extend({ vars: ['AWS_REGION'] })).toThrow('defined twice');
		// @ts-expect-error -- the base env doesn't get the extension's names
		void env.ORIGIN;
	});

	it('refuses a name defined twice', () => {
		expect(() => EnvStore.define({ secrets: ['A'], vars: ['A'] })).toThrow('defined twice');
	});

	it('resolves a Secrets Store binding ({ get() }) shape', async () => {
		await EnvStore.resolve({ TURNSTILE_SECRET_KEY: { get: async () => 'store-secret' } });
		expect(EnvStore.current().secret('TURNSTILE_SECRET_KEY')).toBe('store-secret');
	});

	it('resolves a plain string (.dev.vars/wrangler.jsonc vars)', async () => {
		await EnvStore.resolve({ TURNSTILE_SECRET_KEY: 'plain-secret' });
		expect(EnvStore.current().secret('TURNSTILE_SECRET_KEY')).toBe('plain-secret');
	});

	it('ignores a { get() } binding whose name is not in secrets (Service/VPC bindings share the same Fetcher RPC shape)', async () => {
		process.env.SOME_SERVICE_BINDING = 'dot-env-value';
		await EnvStore.resolve({ SOME_SERVICE_BINDING: { get: async () => 'should-never-be-called' } });
		// Not gated as a secret, so secret() falls straight to the raw (non-string) env value.
		expect(() => EnvStore.current().secret('SOME_SERVICE_BINDING')).toThrow(
			'SOME_SERVICE_BINDING" secret is not configured'
		);
	});

	it('falls back to process.env when .get() throws (unseeded local binding)', async () => {
		process.env.TURNSTILE_SECRET_KEY = 'dot-env-secret';
		await EnvStore.resolve({
			TURNSTILE_SECRET_KEY: {
				get: async () => {
					throw new Error('unseeded');
				},
			},
		});
		expect(EnvStore.current().secret('TURNSTILE_SECRET_KEY')).toBe('dot-env-secret');
	});

	it('falls back to process.env when .get() resolves to non-string garbage (an RPC stub falsely answering `get`)', async () => {
		process.env.TURNSTILE_SECRET_KEY = 'dot-env-secret';
		await EnvStore.resolve({ TURNSTILE_SECRET_KEY: { get: async () => ({ name: 'Fetcher' }) } });
		expect(EnvStore.current().secret('TURNSTILE_SECRET_KEY')).toBe('dot-env-secret');
	});

	it('falls back to process.env when .get() resolves to null', async () => {
		process.env.TURNSTILE_SECRET_KEY = 'dot-env-secret';
		await EnvStore.resolve({ TURNSTILE_SECRET_KEY: { get: async () => null } });
		expect(EnvStore.current().secret('TURNSTILE_SECRET_KEY')).toBe('dot-env-secret');
	});

	it('throws when unresolved and no process.env fallback exists', async () => {
		delete process.env.TURNSTILE_SECRET_KEY;
		await EnvStore.resolve({});
		expect(() => EnvStore.current().secret('TURNSTILE_SECRET_KEY')).toThrow(
			'TURNSTILE_SECRET_KEY" secret is not configured'
		);
	});
});

describe('EnvStore.secretNull()', () => {
	it('returns null instead of throwing when unresolved', async () => {
		await EnvStore.resolve({});
		expect(EnvStore.current().secretNull('MONITOR_RL_BYPASS')).toBeNull();
	});

	it('returns the resolved value when present', async () => {
		await EnvStore.resolve({ MONITOR_RL_BYPASS: 'bypass-token' });
		expect(EnvStore.current().secretNull('MONITOR_RL_BYPASS')).toBe('bypass-token');
	});
});
