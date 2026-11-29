import { describe, expect, it, vi } from 'vitest';

import { mockR2Bucket } from '../workers/testing';
import { R2BindingClient } from './binding';

describe('R2BindingClient', () => {
	it('puts, gets (also as base64) and deletes', async () => {
		const bucket = mockR2Bucket();
		const r2 = new R2BindingClient(bucket);
		await r2.put('a.txt', 'hi', 'text/plain');

		expect(new TextDecoder().decode((await r2.get('a.txt'))!)).toBe('hi');
		expect(await r2.getBase64('a.txt')).toBe(btoa('hi'));
		await r2.delete(['a.txt']);
		expect(await r2.get('a.txt')).toBeNull();
		expect(await r2.getBase64('a.txt')).toBeNull();
	});

	it('passes the content type as http metadata', async () => {
		const bucket = mockR2Bucket();
		const put = vi.spyOn(bucket, 'put');
		await new R2BindingClient(bucket).put('a.txt', 'hi', 'text/plain');
		expect(put).toHaveBeenCalledWith('a.txt', 'hi', {
			httpMetadata: { contentType: 'text/plain' },
		});
	});

	it('putAll stores every item', async () => {
		const bucket = mockR2Bucket();
		await new R2BindingClient(bucket).putAll([
			{ body: 'one', key: 'a' },
			{ body: 'two', key: 'b' },
		]);
		expect([...bucket.objects.keys()]).toEqual(['a', 'b']);
	});

	it('putAll removes the uploads that landed when one fails', async () => {
		const bucket = mockR2Bucket();
		const put = bucket.put.bind(bucket);
		vi.spyOn(bucket, 'put').mockImplementation(async (key, value) => {
			if (key === 'bad') throw new Error('boom');
			return put(key, value);
		});
		await expect(
			new R2BindingClient(bucket).putAll([
				{ body: 'one', key: 'a' },
				{ body: 'x', key: 'bad' },
			])
		).rejects.toThrow('boom');
		expect(bucket.objects.size).toBe(0);
	});
});
