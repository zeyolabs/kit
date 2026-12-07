// Workers KV over a namespace binding. No ambient context, no app-specific knowledge: the binding
// is passed in; the caller decides where it comes from (e.g. `env.CACHE`).

/** What KV stores: text (JSON is text), bytes, or a stream of either. */
export type KvValue = ArrayBuffer | ReadableStream | string;

/** `ttlSeconds`: the value expires after that long (60 or more, KV's minimum). Omit to keep it. */
export type KvPutOptions = { ttlSeconds?: number };

/** The slice of `KVNamespace` we use. */
export interface KvBinding {
	delete(key: string): Promise<void>;
	get(key: string, type: 'arrayBuffer'): Promise<ArrayBuffer | null>;
	get(key: string, type: 'text'): Promise<null | string>;
	put(key: string, value: KvValue, options?: { expirationTtl?: number }): Promise<void>;
}

/** Just the shape callers depend on: a test can hand-write a fake object matching this, or use
 *  `FakeKvClient` from `./testing`. */
export interface IKvClient {
	delete(key: string): Promise<void>;
	/** The value as text, or `null` when the key is missing. */
	get(key: string): Promise<null | string>;
	/** The value as bytes, or `null` when the key is missing. */
	getBytes(key: string): Promise<ArrayBuffer | null>;
	/** The value parsed as JSON, or `null` when the key is missing. */
	getJson<T>(key: string): Promise<null | T>;
	put(key: string, value: KvValue, options?: KvPutOptions): Promise<void>;
	/** Stores `JSON.stringify(value)`. */
	putJson(key: string, value: unknown, options?: KvPutOptions): Promise<void>;
}

/** KV's shortest `expirationTtl`. */
const MIN_TTL = 60;

/** Failures (KV down, over the daily reads or writes) throw, as the binding does: a caller that can
 *  do without the value, like a cache, catches them. */
export class KvClient implements IKvClient {
	constructor(private readonly binding: KvBinding) {}

	async delete(key: string): Promise<void> {
		await this.binding.delete(key);
	}

	get(key: string): Promise<null | string> {
		return this.binding.get(key, 'text');
	}

	getBytes(key: string): Promise<ArrayBuffer | null> {
		return this.binding.get(key, 'arrayBuffer');
	}

	async getJson<T>(key: string): Promise<null | T> {
		const text = await this.get(key);
		return text === null ? null : (JSON.parse(text) as T);
	}

	async put(key: string, value: KvValue, options: KvPutOptions = {}): Promise<void> {
		const { ttlSeconds } = options;
		await this.binding.put(
			key,
			value,
			ttlSeconds === undefined
				? undefined
				: { expirationTtl: Math.max(Math.ceil(ttlSeconds), MIN_TTL) }
		);
	}

	putJson(key: string, value: unknown, options?: KvPutOptions): Promise<void> {
		return this.put(key, JSON.stringify(value), options);
	}
}
