import { describe, expect, it, vi } from 'vitest';

import { KvClient } from './client';

describe('KvClient', () => {
	it('reads and writes JSON with an expiry', async () => {
		const binding = {
			get: vi.fn(() => Promise.resolve({ a: 1 })),
			put: vi.fn(() => Promise.resolve()),
		};
		const kv = new KvClient(binding);
		expect(await kv.getJson('k')).toEqual({ a: 1 });
		expect(binding.get).toHaveBeenCalledWith('k', 'json');
		await kv.putJson('k', { a: 1 }, 600);
		expect(binding.put).toHaveBeenCalledWith('k', '{"a":1}', { expirationTtl: 600 });
	});

	it("raises an expiry under KV's 60-second minimum", async () => {
		const binding = { get: vi.fn(), put: vi.fn(() => Promise.resolve()) };
		await new KvClient(binding).putJson('k', 1, 10);
		expect(binding.put).toHaveBeenCalledWith('k', '1', { expirationTtl: 60 });
	});

	it('never throws: a failed read is null, a failed write is dropped', async () => {
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		const binding = {
			get: vi.fn(() => Promise.reject(new Error('KV GET failed: 429'))),
			put: vi.fn(() => Promise.reject(new Error('KV PUT failed: 429'))),
		};
		const kv = new KvClient(binding);
		expect(await kv.getJson('k')).toBeNull();
		await expect(kv.putJson('k', 1, 60)).resolves.toBeUndefined();
		expect(console.warn).toHaveBeenCalledTimes(2);
	});
});
