import { describe, expect, it, vi } from 'vitest';

import { type KvBinding, KvClient } from './client';
import { FakeKvClient } from './testing';

function binding(values: Record<string, string> = {}) {
	return {
		delete: vi.fn(() => Promise.resolve()),
		get: vi.fn((key: string, type: 'arrayBuffer' | 'text') => {
			const value = values[key];
			if (value === undefined) return Promise.resolve(null);
			return Promise.resolve(type === 'text' ? value : new TextEncoder().encode(value).buffer);
		}),
		put: vi.fn(() => Promise.resolve()),
	};
}

describe('KvClient', () => {
	it('reads text, bytes and JSON, and null for a missing key', async () => {
		const kv = new KvClient(binding({ j: '{"a":1}', t: 'hello' }) as unknown as KvBinding);
		expect(await kv.get('t')).toBe('hello');
		expect(new TextDecoder().decode((await kv.getBytes('t'))!)).toBe('hello');
		expect(await kv.getJson('j')).toEqual({ a: 1 });
		expect(await kv.get('missing')).toBeNull();
		expect(await kv.getJson('missing')).toBeNull();
	});

	it('writes with an expiry only when asked, raised to KV’s 60-second minimum', async () => {
		const b = binding();
		const kv = new KvClient(b as unknown as KvBinding);
		await kv.put('a', 'x');
		await kv.putJson('b', { a: 1 }, { ttlSeconds: 600 });
		await kv.put('c', new Uint8Array([1]).buffer, { ttlSeconds: 10 });
		expect(b.put.mock.calls).toEqual([
			['a', 'x', undefined],
			['b', '{"a":1}', { expirationTtl: 600 }],
			['c', expect.any(ArrayBuffer), { expirationTtl: 60 }],
		]);
	});

	it('passes failures on to the caller', async () => {
		const b = binding();
		b.get.mockRejectedValueOnce(new Error('KV GET failed: 429'));
		await expect(new KvClient(b as unknown as KvBinding).get('k')).rejects.toThrow('429');
	});
});

describe('FakeKvClient', () => {
	it('round-trips text, bytes and JSON', async () => {
		const kv = new FakeKvClient();
		await kv.putJson('j', { a: 1 }, { ttlSeconds: 60 });
		await kv.put('t', 'hi');
		expect(await kv.getJson('j')).toEqual({ a: 1 });
		expect(await kv.get('t')).toBe('hi');
		expect(kv.ttls.get('j')).toBe(60);
		await kv.delete('t');
		expect(await kv.get('t')).toBeNull();
	});
});
