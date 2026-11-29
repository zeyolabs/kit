import { afterEach, describe, expect, it, vi } from 'vitest';

import { FlagsClient, type FlagshipBinding } from './client';
import { FlagsDevClient } from './dev';
import { FakeFlagsClient } from './testing';

afterEach(() => vi.restoreAllMocks());

const binding = (overrides: Partial<FlagshipBinding>): FlagshipBinding => ({
	getBooleanValue: async (_k, d) => d,
	getStringValue: async (_k, d) => d,
	...overrides,
});

describe('FlagsClient.getBoolean', () => {
	it('returns the binding value', async () => {
		const getBooleanValue = vi.fn(async () => true);
		const flags = new FlagsClient(binding({ getBooleanValue }));
		await expect(flags.getBoolean('on')).resolves.toBe(true);
		expect(getBooleanValue).toHaveBeenCalledWith('on', false);
	});

	it('passes the fallback to the binding', async () => {
		const getBooleanValue = vi.fn(async (_k: string, d: boolean) => d);
		const flags = new FlagsClient(binding({ getBooleanValue }));
		await expect(flags.getBoolean('x', true)).resolves.toBe(true);
		expect(getBooleanValue).toHaveBeenCalledWith('x', true);
	});

	it('defaults the fallback to false when the binding throws, and never throws', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const flags = new FlagsClient(
			binding({
				getBooleanValue: async () => {
					throw new Error('flagship down');
				},
			})
		);
		await expect(flags.getBoolean('risky')).resolves.toBe(false);
		expect(warn).toHaveBeenCalledOnce();
	});

	it('uses an explicit fallback when the binding throws', async () => {
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		const flags = new FlagsClient(
			binding({
				getBooleanValue: async () => {
					throw 'nope';
				},
			})
		);
		await expect(flags.getBoolean('x', true)).resolves.toBe(true);
	});
});

describe('FlagsClient.getString', () => {
	it('returns the binding value, passing the fallback', async () => {
		const getStringValue = vi.fn(async () => 'me@example.com');
		const flags = new FlagsClient(binding({ getStringValue }));
		await expect(flags.getString('redirect')).resolves.toBe('me@example.com');
		expect(getStringValue).toHaveBeenCalledWith('redirect', '');
	});

	it('returns the fallback when the binding throws, and never throws', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const flags = new FlagsClient(
			binding({
				getStringValue: async () => {
					throw new Error('flagship down');
				},
			})
		);
		await expect(flags.getString('redirect')).resolves.toBe('');
		await expect(flags.getString('redirect', 'none')).resolves.toBe('none');
		expect(warn).toHaveBeenCalledTimes(2);
	});
});

describe('FakeFlagsClient', () => {
	it('keeps string and boolean flags apart', async () => {
		const flags = new FakeFlagsClient();
		flags.set('s', 'value');
		await expect(flags.getString('s')).resolves.toBe('value');
		await expect(flags.getBoolean('s', true)).resolves.toBe(true);
		await expect(flags.getString('missing', 'x')).resolves.toBe('x');
	});

	it('returns the fallback until set, then the set value', async () => {
		const flags = new FakeFlagsClient();
		await expect(flags.getBoolean('a')).resolves.toBe(false);
		await expect(flags.getBoolean('a', true)).resolves.toBe(true);
		flags.set('a', true);
		await expect(flags.getBoolean('a')).resolves.toBe(true);
		flags.set('a', false);
		await expect(flags.getBoolean('a', true)).resolves.toBe(false);
	});
});

describe('FlagsDevClient', () => {
	it('returns the fallback until set, then the set value', async () => {
		vi.spyOn(console, 'log').mockImplementation(() => {});
		const flags = new FlagsDevClient();
		await expect(flags.getBoolean('a')).resolves.toBe(false);
		flags.set('a', true);
		await expect(flags.getBoolean('a')).resolves.toBe(true);
	});
});
