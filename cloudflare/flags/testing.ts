import type { IFlagsClient } from './client';

/** In-memory `FlagsClient` stand-in for tests: seed flags with `set`, no binding needed. */
export class FakeFlagsClient implements IFlagsClient {
	private readonly store = new Map<string, boolean | string>();

	async getBoolean(key: string, fallback = false): Promise<boolean> {
		const value = this.store.get(key);
		return typeof value === 'boolean' ? value : fallback;
	}

	async getString(key: string, fallback = ''): Promise<string> {
		const value = this.store.get(key);
		return typeof value === 'string' ? value : fallback;
	}

	set(key: string, value: boolean | string): void {
		this.store.set(key, value);
	}
}
