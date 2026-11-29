import type { IFlagsClient } from './client';

/** In-memory client for local dev where there is no Flagship binding: every flag reads as its
 *  fallback unless set. Use `set` from a dev script or REPL to flip one. */
export class FlagsDevClient implements IFlagsClient {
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
		console.log(`[flags:dev] ${key} = ${JSON.stringify(value)}`);
	}
}
