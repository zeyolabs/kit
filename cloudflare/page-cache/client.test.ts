import { describe, expect, it } from 'vitest';

import { FakeKvClient } from '../kv/testing';
import { PageCacheClient } from './client';

function fakeCache() {
	const pages = new Map<string, Response>();
	const cache = {
		match: (key: Request) => Promise.resolve(pages.get(key.url)?.clone()),
		put: (key: Request, response: Response) => {
			pages.set(key.url, response.clone());
			return Promise.resolve();
		},
	} as unknown as Cache;
	return { cache, pages };
}

const page = () =>
	new Response('<html>home</html>', {
		headers: { 'content-security-policy': "script-src 'nonce-a'", 'content-type': 'text/html' },
	});
const URL_ = 'https://shop.test/';

describe('PageCacheClient', () => {
	it('stores locally with max-age, and shared only when given sharedSeconds', async () => {
		const { cache, pages } = fakeCache();
		const kv = new FakeKvClient();
		const client = new PageCacheClient(cache, kv);
		await client.put(URL_, page(), { seconds: 300 });
		expect(pages.get(URL_)?.headers.get('Cache-Control')).toBe('public, max-age=300');
		expect(await kv.get(URL_)).toBeNull();

		await client.put(URL_, page(), { seconds: 300, sharedSeconds: 600 });
		expect(kv.ttls.get(URL_)).toBe(600);
	});

	it('another data centre gets the shared copy, with its headers', async () => {
		const kv = new FakeKvClient();
		await new PageCacheClient(fakeCache().cache, kv).put(URL_, page(), {
			seconds: 300,
			sharedSeconds: 600,
		});

		const other = new PageCacheClient(fakeCache().cache, kv);
		expect(await other.match(URL_)).toBeNull(); // the shared copy is opt-in per lookup
		const hit = await other.match(URL_, { shared: true });
		expect(hit?.source).toBe('shared');
		expect(hit?.response.headers.get('content-security-policy')).toBe("script-src 'nonce-a'");
		expect(await hit?.response.text()).toBe('<html>home</html>');
	});

	it('prefers the local copy', async () => {
		const { cache } = fakeCache();
		const client = new PageCacheClient(cache, new FakeKvClient());
		await client.put(URL_, page(), { seconds: 300, sharedSeconds: 600 });
		expect((await client.match(URL_, { shared: true }))?.source).toBe('local');
	});

	it('treats a failing cache as a miss and never throws', async () => {
		const broken = {
			match: () => Promise.reject(new Error('cache down')),
			put: () => Promise.reject(new Error('cache down')),
		} as unknown as Cache;
		const kv = new FakeKvClient();
		kv.getJson = () => Promise.reject(new Error('KV GET failed: 429'));
		kv.putJson = () => Promise.reject(new Error('KV PUT failed: 429'));
		const client = new PageCacheClient(broken, kv);
		expect(await client.match(URL_, { shared: true })).toBeNull();
		await expect(
			client.put(URL_, page(), { seconds: 300, sharedSeconds: 600 })
		).resolves.toBeUndefined();
	});

	it('works without a shared tier', async () => {
		const client = new PageCacheClient(fakeCache().cache, null);
		await client.put(URL_, page(), { seconds: 300, sharedSeconds: 600 });
		expect((await client.match(URL_, { shared: true }))?.source).toBe('local');
	});
});
