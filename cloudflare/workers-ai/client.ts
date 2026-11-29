import type { Ai } from '@cloudflare/workers-types';

import { binding, EnvStore } from '../../utils/env';

const env = EnvStore.define({ bindings: { AI: binding<Ai>() } });

export interface IWorkersAiClient {
	run(...args: Parameters<Ai['run']>): ReturnType<Ai['run']>;
}

/**
 * Thin wrapper over the Workers AI binding (`env.AI` — Cloudflare's own hosted models). No
 * business logic of its own — a feature builds its own prompt and parses its own output; this
 * just forwards to the binding.
 */
export class WorkersAiClient implements IWorkersAiClient {
	constructor(private readonly binding: Ai) {}

	run(...args: Parameters<Ai['run']>): ReturnType<Ai['run']> {
		return this.binding.run(...args);
	}
}

/** Built fresh per call, same as `gates()` — the binding itself is cheap to wrap, nothing to
 *  isolate-cache. */
export function workersAi(): WorkersAiClient {
	return new WorkersAiClient(env.AI);
}
