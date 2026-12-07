import type { IKvClient } from './client';

/** In-memory `IKvClient`. Expiry isn't simulated; `ttls` records what each write asked for. */
export class FakeKvClient implements IKvClient {
	readonly ttls = new Map<string, number>();
	private readonly values = new Map<string, string>();

	async getJson<T>(key: string): Promise<null | T> {
		const value = this.values.get(key);
		return value === undefined ? null : (JSON.parse(value) as T);
	}

	async putJson(key: string, value: unknown, ttlSeconds: number): Promise<void> {
		this.values.set(key, JSON.stringify(value));
		this.ttls.set(key, ttlSeconds);
	}
}
