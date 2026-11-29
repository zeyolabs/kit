declare const bindingType: unique symbol;
/** A binding's type in `EnvStore.define`: `{ DB: binding<D1Database>() }`. */
export type Binding<T> = { readonly [bindingType]: T };
export const binding = <T>(): Binding<T> => ({}) as Binding<T>;

type EnvSpec<S extends string, V extends string, B extends Record<string, Binding<unknown>>> = {
	bindings?: B;
	/** Secrets Store bindings: fetched by `resolve()`. */
	secrets?: readonly S[];
	/** Plain `vars`. */
	vars?: readonly V[];
};

type Props<S extends string, V extends string, B extends Record<string, Binding<unknown>>> = {
	readonly [K in keyof B]: B[K] extends Binding<infer T> ? T : never;
} & { readonly [K in S | V]: string };

/** One property per defined name: secrets and vars as strings, bindings as their own type. */
export type DefinedEnv<Base> = Base & {
	/** This env plus more names, e.g. an app building on its core package's env. */
	extend<
		const S extends string = never,
		const V extends string = never,
		B extends Record<string, Binding<unknown>> = Record<never, Binding<unknown>>,
	>(
		spec: EnvSpec<S, V, B>
	): DefinedEnv<Base & Props<S, V, B>>;
};

/** Config vars (`vars` in wrangler.jsonc) AND secrets (Secrets Store bindings in prod, plain
 *  strings in local `.dev.vars`/`.env`) — one store for both. Construct directly in tests
 *  (`new EnvStore({ AUTH_URL: '...' })`) — real validation logic, no fake method stubs to keep in
 *  sync. Production gets the one real instance via `resolve()`/`envStore()` below. */
export class EnvStore {
	private static instance: EnvStore | null = null;
	private static readonly secretNames = new Set<string>();

	private readonly secrets: Record<string, string> = {};

	constructor(private readonly env: Record<string, unknown>) {}

	static current(): EnvStore {
		if (!EnvStore.instance) throw new Error('EnvStore.resolve() has not run yet');
		return EnvStore.instance;
	}

	/** The env a package reads, typed by name. Call at module scope in a module the entry point
	 *  (hooks, Worker) imports: `resolve()` fetches only defined secrets, on the first request.
	 *  Properties read the resolved store on access, so read them inside handlers. */
	static define<
		const S extends string = never,
		const V extends string = never,
		B extends Record<string, Binding<unknown>> = Record<never, Binding<unknown>>,
	>(spec: EnvSpec<S, V, B>): DefinedEnv<Props<S, V, B>> {
		return EnvStore.build({}, spec) as DefinedEnv<Props<S, V, B>>;
	}

	/** Test-only: clears the cached instance so the next `resolve()` call rebuilds against
	 *  whatever env is current. A real isolate never needs this — the binding is isolate-stable
	 *  for its whole lifetime; only a test process resolving many different envs does. */
	static resetForTests(): void {
		EnvStore.instance = null;
	}

	/** Builds the one real instance for this isolate — idempotent. Called from `runWithContext`,
	 *  or directly (a Durable Object, say) if that never runs. Takes `unknown` so callers never
	 *  need their own cast.
	 *
	 *  Eagerly resolves every binding named in the configured secrets so `secret()` can stay sync afterward.
	 *  Gated on the name, not the binding's shape: Secrets Store, Service Bindings, and VPC services
	 *  are all backed by the identical `Fetcher` RPC stub (same `constructor.name`, same prototype,
	 *  zero own keys — verified live), so a prior attempt at excluding fetch-shaped bindings from
	 *  this scan (#1262) instead excluded every real secret too and broke them all in prod (reverted
	 *  in #1263). Filtering by name is the only signal that's actually reliable, and as a side
	 *  effect it also means `.get()` is never called on a Service/VPC binding, so it stops causing a
	 *  spurious cross-worker RPC exception log too. The names come from `EnvStore.define(...)`.
	 *
	 *  Local resolution is unreliable in two distinct ways (see the wiki): `.get()` can throw (an
	 *  unseeded binding), or it can resolve cleanly to something that isn't a real secret at all —
	 *  `null`, or even a non-string value. Either case falls back to a same-named `process.env`
	 *  value (populated from `.env` by the SvelteKit/Vite dev server) so `secret()` works the same
	 *  locally as in prod without every app re-implementing this fallback itself; if that's unset
	 *  too, the secret is left unresolved, surfaced only if something actually reads it via
	 *  `secret()`. `process` is absent in the real Workers runtime (no `nodejs_compat` polyfill
	 *  covers it here), so this fallback only ever fires under local dev. */
	static async resolve(env: unknown): Promise<void> {
		if (EnvStore.instance) return;
		const secretNames = EnvStore.secretNames;
		const raw = env as Record<string, unknown>;
		const instance = new EnvStore(raw);
		const nodeEnv = typeof process === 'undefined' ? undefined : process.env;
		await Promise.all(
			Object.entries(raw).map(async ([name, value]) => {
				if (
					secretNames.has(name) &&
					value != null &&
					typeof value === 'object' &&
					typeof (value as { get?: unknown }).get === 'function'
				) {
					let resolved: string | undefined;
					try {
						const got = await (value as { get(): Promise<unknown> }).get();
						resolved = typeof got === 'string' && got.length > 0 ? got : undefined;
					} catch {
						resolved = undefined;
					}
					const fallback = resolved ?? nodeEnv?.[name];
					if (fallback) instance.secrets[name] = fallback;
				}
			})
		);
		EnvStore.instance = instance;
	}

	private static build(
		base: object,
		spec: EnvSpec<string, string, Record<string, Binding<unknown>>>
	): object {
		const { extend: _, ...names } = Object.getOwnPropertyDescriptors(base);
		const env = Object.defineProperties({}, names);
		const add = (name: string, read: (store: EnvStore) => unknown) => {
			if (name in env) throw new Error(`EnvStore.define: "${name}" is defined twice`);
			Object.defineProperty(env, name, { enumerable: true, get: () => read(EnvStore.current()) });
		};
		for (const name of spec.secrets ?? []) {
			EnvStore.secretNames.add(name);
			add(name, (store) => store.secret(name));
		}
		for (const name of spec.vars ?? []) add(name, (store) => store.string(name));
		for (const name of Object.keys(spec.bindings ?? {})) add(name, (store) => store.binding(name));
		Object.defineProperty(env, 'extend', {
			value: (more: EnvSpec<string, string, Record<string, Binding<unknown>>>) =>
				EnvStore.build(env, more),
		});
		return env;
	}

	/** Any other raw binding (Workers AI, R2, a Durable Object namespace, …) that isn't a plain
	 *  var/VPC-fetch-shaped/secret — just existence-checked, then handed back as `T`. */
	binding<T>(name: string): T {
		const value = this.env[name];
		if (!value) throw new Error(`EnvStore: "${name}" binding is not configured`);
		return value as T;
	}

	/** A Cloudflare Hyperdrive binding. */
	hyperdrive(name: string): Hyperdrive {
		return this.binding<Hyperdrive>(name);
	}

	/** A numeric `vars` entry (e.g. `SENDER_BATCH_LIMIT: "500"`) — still a string in
	 *  wrangler.jsonc, parsed and validated here instead of a bare `Number(...)` at the call site,
	 *  which silently produces `NaN` on a bad value rather than failing. */
	int(name: string): number {
		const value = this.string(name);
		const parsed = Number(value);
		if (!Number.isInteger(parsed))
			throw new Error(`EnvStore: "${name}" ("${value}") is not an integer`);
		return parsed;
	}

	/** A secret: a Secrets Store binding in prod (resolved in `resolve()` when its name was
	 *  defined), or a plain string locally. Prefer the typed env from `define`. */
	secret(name: string): string {
		const resolved = this.secrets[name];
		if (resolved != null) return resolved;
		const value = this.env[name];
		if (typeof value === 'string') return value;
		throw new Error(`EnvStore: "${name}" secret is not configured in this env`);
	}

	/** Same as `secret()` but for a secret that's genuinely optional — `null` instead of throwing
	 *  when unresolved (unset in this env, or an unseeded local Secrets Store binding with no
	 *  `.env` fallback either). */
	secretNull(name: string): null | string {
		const resolved = this.secrets[name];
		if (resolved != null) return resolved;
		const value = this.env[name];
		return typeof value === 'string' && value !== '' ? value : null;
	}

	/** No enumerated key list: this env's own vars vary too widely per app/worker to maintain one,
	 *  and a typo'd name still fails loudly, just at first call instead of at compile time. */
	string(name: string): string {
		const value = this.lookup(name);
		if (typeof value !== 'string') throw new Error(`EnvStore: "${name}" is not a string`);
		return value;
	}

	/** Same as `string()` but for a var that's genuinely optional (some apps/workers set it,
	 *  others don't) — `null` instead of throwing when unset. */
	stringNull(name: string): null | string {
		const value = this.env[name];
		if (value == null || value === '') return null;
		if (typeof value !== 'string') throw new Error(`EnvStore: "${name}" is not a string`);
		return value;
	}

	/** A Workers VPC Service binding (`fetch`/`connect`, real Cloudflare shape — no cast needed at
	 *  the call site). */
	vpc(name: string): Fetcher {
		const value = this.env[name];
		if (!value) throw new Error(`EnvStore: "${name}" VPC binding is not configured`);
		return value as Fetcher;
	}

	/** Same as `vpc()` but for a VPC binding that's genuinely optional (e.g. local dev has no VPC
	 *  services at all) — `null` instead of throwing when unset. */
	vpcNull(name: string): Fetcher | null {
		const value = this.env[name];
		return value ? (value as Fetcher) : null;
	}

	private lookup(name: string): unknown {
		const value = this.env[name];
		if (
			value != null &&
			typeof value === 'object' &&
			typeof (value as { get?: unknown }).get === 'function'
		) {
			throw new Error(`EnvStore: "${name}" is a Secrets Store binding — use secret() instead`);
		}
		if (value == null || value === '') {
			throw new Error(`EnvStore: "${name}" is not configured in this env`);
		}
		return value;
	}
}

export function envStore(): EnvStore {
	return EnvStore.current();
}
