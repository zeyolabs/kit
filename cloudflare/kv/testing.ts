import type { IKvClient, KvPutOptions, KvValue } from './client';

/** In-memory `IKvClient`. Expiry isn't simulated; `ttls` records what each write asked for. */
export class FakeKvClient implements IKvClient {
	readonly ttls = new Map<string, number | undefined>();
	private readonly values = new Map<string, ArrayBuffer>();

	async delete(key: string): Promise<void> {
		this.values.delete(key);
		this.ttls.delete(key);
	}

	async get(key: string): Promise<null | string> {
		const bytes = this.values.get(key);
		return bytes ? new TextDecoder().decode(bytes) : null;
	}

	async getBytes(key: string): Promise<ArrayBuffer | null> {
		return this.values.get(key) ?? null;
	}

	async getJson<T>(key: string): Promise<null | T> {
		const text = await this.get(key);
		return text === null ? null : (JSON.parse(text) as T);
	}

	async put(key: string, value: KvValue, options: KvPutOptions = {}): Promise<void> {
		this.values.set(key, await new Response(value).arrayBuffer());
		this.ttls.set(key, options.ttlSeconds);
	}

	putJson(key: string, value: unknown, options?: KvPutOptions): Promise<void> {
		return this.put(key, JSON.stringify(value), options);
	}
}
