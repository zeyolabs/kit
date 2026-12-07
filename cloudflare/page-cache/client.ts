// Whole pages in Cloudflare's cache. No ambient context, no app-specific knowledge: the caches are
// passed in; `AppHooks.cachePublicPages` decides which pages and builds this from the Workers runtime.

import type { IKvClient } from '../kv/client';

/** Where a stored page came from: this data centre's cache, or the copy every data centre shares. */
export type PageCacheSource = 'local' | 'shared';

/** `seconds` in this data centre's cache; `sharedSeconds` also in the shared copy, when there is one. */
export type PageCacheTtl = { seconds: number; sharedSeconds?: number };

/** Just the shape callers depend on: a test can hand-write a fake object matching this. */
export interface IPageCacheClient {
	/** The stored page for `url`, or `null`. Asks the shared copy only when `shared` is set (it costs
	 *  a KV read). Never throws: a failing cache is a miss. */
	match(
		url: string,
		options?: { shared?: boolean }
	): Promise<null | { response: Response; source: PageCacheSource }>;
	/** Stores `response` for `url`. Never throws: a page that isn't stored renders again next time.
	 *  `response` is read, so pass a clone. */
	put(url: string, response: Response, ttl: PageCacheTtl): Promise<void>;
}

/** What the shared copy holds per URL: the page's headers and body. */
type SharedPage = { body: string; headers: [string, string][] };

/**
 * Two tiers. Cloudflare's cache (`caches.default`) belongs to one data centre, so on its own each
 * data centre renders the page again. The shared tier is KV, which every data centre reads, so they
 * share one render. KV costs a read per local miss and a write per render (Workers Free: 100,000
 * reads and 1,000 writes a day), so it is only used for the pages given `sharedSeconds`.
 */
export class PageCacheClient implements IPageCacheClient {
	constructor(
		private readonly local: Cache,
		private readonly shared: IKvClient | null
	) {}

	async match(
		url: string,
		options: { shared?: boolean } = {}
	): Promise<null | { response: Response; source: PageCacheSource }> {
		const hit = await this.local.match(new Request(url)).catch(() => undefined);
		if (hit) return { response: hit, source: 'local' };
		if (!options.shared || !this.shared) return null;
		const page = await this.shared.getJson<SharedPage>(url).catch(() => null);
		if (!page) return null;
		return { response: new Response(page.body, { headers: page.headers }), source: 'shared' };
	}

	async put(url: string, response: Response, ttl: PageCacheTtl): Promise<void> {
		const body = await response.text();
		const local = new Response(body, response);
		local.headers.set('Cache-Control', `public, max-age=${ttl.seconds}`);
		const writes = [this.local.put(new Request(url), local)];
		if (ttl.sharedSeconds && this.shared) {
			const page: SharedPage = { body, headers: [...response.headers] };
			writes.push(this.shared.putJson(url, page, { ttlSeconds: ttl.sharedSeconds }));
		}
		await Promise.allSettled(writes);
	}
}
