// JSON values in Workers KV over a namespace binding. No ambient context, no app-specific
// knowledge: the binding is passed in; the caller decides where it comes from (e.g. `env.CACHE`).

/** The slice of `KVNamespace` we use. */
export interface KvBinding {
	get(key: string, type: 'json'): Promise<unknown>;
	put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

/** Just the shape callers depend on: a test can hand-write a fake object matching this, or use
 *  `FakeKvClient` from `./testing`. */
export interface IKvClient {
	/** Never throws. `null` when the key is missing or KV fails (down, or over the daily reads). */
	getJson<T>(key: string): Promise<null | T>;
	/** Never throws: a failed write (e.g. over the daily writes) is logged and dropped. KV's shortest
	 *  expiry is 60 seconds, so a shorter `ttlSeconds` becomes 60. */
	putJson(key: string, value: unknown, ttlSeconds: number): Promise<void>;
}

/** KV's shortest `expirationTtl`. */
const MIN_TTL = 60;

/** For values that are fine to lose: a cache in front of something slower or metered. */
export class KvClient implements IKvClient {
	constructor(private readonly binding: KvBinding) {}

	async getJson<T>(key: string): Promise<null | T> {
		try {
			return ((await this.binding.get(key, 'json')) as null | T) ?? null;
		} catch (e) {
			console.warn(`kv: ${key} unreadable`, { error: e instanceof Error ? e.message : String(e) });
			return null;
		}
	}

	async putJson(key: string, value: unknown, ttlSeconds: number): Promise<void> {
		try {
			const expirationTtl = Math.max(Math.ceil(ttlSeconds), MIN_TTL);
			await this.binding.put(key, JSON.stringify(value), { expirationTtl });
		} catch (e) {
			console.warn(`kv: ${key} not written`, { error: e instanceof Error ? e.message : String(e) });
		}
	}
}
