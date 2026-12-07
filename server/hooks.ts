import type { Handle, HandleServerError } from '@sveltejs/kit/hooks';

import { runWithContext } from '../cloudflare/context';
import { type KvBinding, KvClient } from '../cloudflare/kv/client';
import { type IPageCacheClient, PageCacheClient } from '../cloudflare/page-cache/client';
import { waitUntil } from '../cloudflare/wait-until';
import { workersEnv } from '../cloudflare/workers-env';
import { isMalformedFormRequest, logRemoteValidation } from './remote-functions';

/**
 * A public page worth keeping in Cloudflare's cache: an exact path, or everything under a prefix.
 * `seconds` is the data centre's own cache. `shared` also keeps the page in the `PAGE_CACHE` KV
 * namespace for that many seconds (60 or more), so every data centre gets the one render.
 */
export type PublicPageRule = ({ exact: string } | { prefix: string }) & {
	seconds: number;
	shared?: number;
};

const CACHEABLE_TYPES = /^(text\/html|application\/xml|text\/xml)\b/;

function cacheRule(rules: readonly PublicPageRule[], pathname: string): null | PublicPageRule {
	for (const rule of rules) {
		const hit = 'exact' in rule ? pathname === rule.exact : pathname.startsWith(rule.prefix);
		if (hit) return rule;
	}
	return null;
}

/** `null` outside the Workers runtime (no `caches`). */
async function pageCacheClient(): Promise<IPageCacheClient | null> {
	const local = (globalThis as { caches?: { default?: Cache } }).caches?.default;
	if (!local) return null;
	const { PAGE_CACHE } = await workersEnv();
	return new PageCacheClient(local, PAGE_CACHE ? new KvClient(PAGE_CACHE as KvBinding) : null);
}

function withMark(response: Response, mark: 'HIT' | 'MISS' | 'SHARED'): Response {
	const marked = new Response(response.body, response);
	marked.headers.set('X-Page-Cache', mark);
	return marked;
}

/**
 * The server hooks every app shares. `handleError` is
 * `AppHooks.serverErrors(Sentry.handleErrorWithSentry(AppHooks.logError))`; `context` goes right
 * after Sentry in the `handle` sequence and `securityHeaders` last.
 */
export const AppHooks = {
	/** Runs the request in kit's context: resolves the env on an isolate's first request (so
	 *  `env.SECRET` and `getDb()` work), before any handle that reads a secret or the database. */
	context: (async ({ event, resolve }) =>
		runWithContext(await workersEnv(), () => resolve(event))) satisfies Handle,

	/** Logs to the console too, so Workers Logs have the error when Sentry's quota is spent. */
	logError: (({ error, event }) => {
		console.error(`${event.request.method} ${event.url.pathname}`, error);
	}) satisfies HandleServerError,

	/**
	 * Security headers for every response. A `private` app (behind a login: admin, internal tools)
	 * is also never cached or indexed; a public site sets that per route itself.
	 */
	securityHeaders({ private: isPrivate }: { private: boolean }): Handle {
		return async ({ event, resolve }) => {
			let response = await resolve(event);
			// A WebSocket upgrade's headers can't change.
			if (response.status === 101) return response;
			try {
				response.headers.set('X-Content-Type-Options', 'nosniff');
			} catch {
				// A response passed through from a service binding has immutable headers: copy it.
				response = new Response(response.body, response);
				response.headers.set('X-Content-Type-Options', 'nosniff');
			}
			response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
			response.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
			if (isPrivate) {
				response.headers.set('Cache-Control', 'private, no-store');
				response.headers.set('Referrer-Policy', 'same-origin');
				response.headers.set('X-Robots-Tag', 'noindex, nofollow');
			} else {
				response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
			}
			return response;
		};
	},

	/**
	 * Keeps the public pages in `rules` in Cloudflare's cache for a few seconds or minutes, so a
	 * crawler hitting the same page again and again costs one render, not one per request. Only an
	 * anonymous GET is served from, or stored in, the cache: a request with any cookie (a signed-in
	 * visitor, a basket) and a response that sets one always go to the app, as does anything but a
	 * 200 page or XML. Put it before the handles that read the session, so a hit skips them. The
	 * cache is per URL, so the same nonce and data go to everyone for `seconds`.
	 *
	 * Cloudflare's cache belongs to one data centre, so each one renders the page again. A rule with
	 * `shared` also keeps the page in the `PAGE_CACHE` KV namespace, read on a local miss, so all of
	 * them share one render. Each render writes KV once: Workers Free allows 1,000 writes and
	 * 100,000 reads a day, so give `shared` only to a handful of pages, for minutes, not seconds.
	 * Without the binding, `shared` is ignored.
	 */
	cachePublicPages(rules: readonly PublicPageRule[]): Handle {
		return async ({ event, resolve }) => {
			const rule = cacheRule(rules, event.url.pathname);
			if (rule === null || event.request.method !== 'GET') return resolve(event);
			if (event.request.headers.has('cookie')) return resolve(event);
			const pages = await pageCacheClient();
			if (!pages) return resolve(event);

			const url = `${event.url.origin}${event.url.pathname}${event.url.search}`;
			const hit = await pages.match(url, { shared: rule.shared !== undefined });
			if (hit?.source === 'local') return withMark(hit.response, 'HIT');

			const response = hit?.response ?? (await resolve(event));
			const type = response.headers.get('content-type') ?? '';
			if (
				response.status !== 200 ||
				response.headers.has('set-cookie') ||
				!CACHEABLE_TYPES.test(type)
			) {
				return response;
			}
			// A page from the shared copy is only kept locally; a fresh render goes to both.
			const sharedSeconds = hit ? undefined : rule.shared;
			void waitUntil(pages.put(url, response.clone(), { seconds: rule.seconds, sharedSeconds }));
			return withMark(response, hit ? 'SHARED' : 'MISS');
		};
	},

	/**
	 * SvelteKit 3 sends every error to `handleError`. Remote-function validation failures are logged
	 * with the function's name, forged form posts answer 400, expected errors (`error(404)`, unknown
	 * routes) are dropped, and only real failures reach `report`.
	 */
	serverErrors(report: HandleServerError): HandleServerError {
		return (input) => {
			if (input.kind === 'validation') return logRemoteValidation(input.event, input.issues);
			if (isMalformedFormRequest(input.error)) return { message: 'Bad request', status: 400 };
			if (input.kind !== 'unknown' && input.error.status < 500) return;
			return report(input);
		};
	},
};
