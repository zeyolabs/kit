import type { WorkerContext } from '.';

/** Builds a `WorkerContext` for calling an `HttpHandler` directly in a test, same shape
 *  `WorkerRouter.fetch` would build for a real request. */
export function fakeContext<Env>(request: Request, url: URL, env: Env): WorkerContext<Env> {
	return {
		env,
		executionCtx: { waitUntil: () => {} } as unknown as ExecutionContext,
		json: (data, status = 200) => Response.json(data, { status }),
		req: request,
		route: url.pathname,
		url,
	};
}

/** In-memory `DurableObjectStorage` stand-in for tests: `get`/`put`/`list` (single-key and
 *  bulk forms) and a single-slot alarm (`getAlarm`/`setAlarm`/`deleteAlarm`) round-trip for
 *  real, no real DO runtime needed. `list`'s `prefix`/`reverse` match real key-ordering
 *  semantics (lexicographic). The returned client also carries a `reset()`.
 *
 *  `DurableObjectStorage` is a large interface (`sql`, `kv`, `transaction`, bookmarks) — only
 *  `get`/`put`/`list`/the alarm methods are implemented, since that's the entire surface any
 *  current caller uses. Everything else throws instead of silently no-op'ing, so a caller that
 *  reaches past these gets a loud failure at the call site, not a silent gap — same stance as
 *  `mockRedis()` (`packages/kit/storage/redis/testing.ts`). Add a case if a test needs one. */
export function mockDurableObjectStorage(): DurableObjectStorage & { reset: () => void } {
	const rows = new Map<string, unknown>();
	let alarm: null | number = null;

	function get<T>(key: string): Promise<T | undefined>;
	function get<T>(keys: string[]): Promise<Map<string, T>>;
	function get<T>(keyOrKeys: string | string[]): Promise<Map<string, T> | T | undefined> {
		if (Array.isArray(keyOrKeys)) {
			const out = new Map<string, T>();
			for (const k of keyOrKeys) {
				if (rows.has(k)) out.set(k, rows.get(k) as T);
			}
			return Promise.resolve(out);
		}
		return Promise.resolve(rows.get(keyOrKeys) as T | undefined);
	}

	function put<T>(key: string, value: T): Promise<void>;
	function put<T>(entries: Record<string, T>): Promise<void>;
	function put<T>(keyOrEntries: Record<string, T> | string, value?: T): Promise<void> {
		if (typeof keyOrEntries === 'string') {
			rows.set(keyOrEntries, value);
		} else {
			for (const [k, v] of Object.entries(keyOrEntries)) rows.set(k, v);
		}
		return Promise.resolve();
	}

	function list<T>(options?: DurableObjectListOptions): Promise<Map<string, T>> {
		const prefix = options?.prefix ?? '';
		let keys = [...rows.keys()].filter((k) => k.startsWith(prefix)).sort();
		if (options?.reverse) keys = keys.reverse();
		if (options?.limit !== undefined) keys = keys.slice(0, options.limit);
		const out = new Map<T extends never ? never : string, T>();
		for (const k of keys) out.set(k as never, rows.get(k) as T);
		return Promise.resolve(out as Map<string, T>);
	}

	const notImplemented = (method: string) => () => {
		throw new Error(`mockDurableObjectStorage(): "${method}" is not implemented`);
	};

	return {
		delete: notImplemented('delete'),
		deleteAlarm: () => {
			alarm = null;
			return Promise.resolve();
		},
		deleteAll: notImplemented('deleteAll'),
		get,
		getAlarm: () => Promise.resolve(alarm),
		getBookmarkForTime: notImplemented('getBookmarkForTime'),
		getCurrentBookmark: notImplemented('getCurrentBookmark'),
		list,
		onNextSessionRestoreBookmark: notImplemented('onNextSessionRestoreBookmark'),
		put,
		reset: () => {
			rows.clear();
			alarm = null;
		},
		setAlarm: (time: Date | number) => {
			alarm = time instanceof Date ? time.getTime() : time;
			return Promise.resolve();
		},
		sync: notImplemented('sync'),
		transaction: notImplemented('transaction'),
		transactionSync: notImplemented('transactionSync'),
	} as unknown as DurableObjectStorage & { reset: () => void };
}

const unsupported = (mock: string, method: string) => () => {
	throw new Error(`${mock}(): "${method}" is not implemented`);
};

/** In-memory R2 bucket binding for tests: `put`, `get`, `head`, `delete` (one key or many) and
 *  `list` (by prefix) round-trip for real; `objects` holds the stored bytes for assertions.
 *  Anything else throws, like `mockDurableObjectStorage`. */
export function mockR2Bucket(): R2Bucket & { objects: Map<string, ArrayBuffer> } {
	const objects = new Map<string, ArrayBuffer>();
	const meta = (key: string, body: ArrayBuffer) =>
		({ key, size: body.byteLength, uploaded: new Date() }) as unknown as R2Object;

	return {
		createMultipartUpload: unsupported('mockR2Bucket', 'createMultipartUpload'),
		delete: async (keys: string | string[]) => {
			for (const key of [keys].flat()) objects.delete(key);
		},
		get: async (key: string) => {
			const body = objects.get(key);
			if (!body) return null;
			return { ...meta(key, body), arrayBuffer: async () => body } as unknown as R2ObjectBody;
		},
		head: async (key: string) => {
			const body = objects.get(key);
			return body ? meta(key, body) : null;
		},
		list: async (options?: R2ListOptions) => {
			const prefix = options?.prefix ?? '';
			const matching = [...objects].filter(([key]) => key.startsWith(prefix));
			return {
				delimitedPrefixes: [],
				objects: matching.map(([key, body]) => meta(key, body)),
				truncated: false,
			} as unknown as R2Objects;
		},
		objects,
		put: async (key: string, value: unknown) => {
			const body = await new Response(value as BodyInit).arrayBuffer();
			objects.set(key, body);
			return meta(key, body);
		},
		resumeMultipartUpload: unsupported('mockR2Bucket', 'resumeMultipartUpload'),
	} as unknown as R2Bucket & { objects: Map<string, ArrayBuffer> };
}

/** A message as `mockQueue` recorded it. */
export type SentMessage<T> = { body: T; contentType?: QueueContentType; delaySeconds?: number };

/** Queue producer binding for tests: delivers nothing, records every message. `sent` has each one
 *  (from `send` and `sendBatch`); `batches` has one entry per `sendBatch` call. */
export function mockQueue<T>(): Queue<T> & { batches: SentMessage<T>[][]; sent: SentMessage<T>[] } {
	const sent: SentMessage<T>[] = [];
	const batches: SentMessage<T>[][] = [];

	return {
		batches,
		metrics: unsupported('mockQueue', 'metrics'),
		send: async (body: T, options?: QueueSendOptions) => {
			sent.push({ body, ...options });
		},
		sendBatch: async (messages: Iterable<MessageSendRequest<T>>) => {
			const batch = [...messages].map(({ body, contentType, delaySeconds }) => ({
				body,
				...(contentType !== undefined && { contentType }),
				...(delaySeconds !== undefined && { delaySeconds }),
			}));
			batches.push(batch);
			sent.push(...batch);
		},
		sent,
	} as unknown as Queue<T> & { batches: SentMessage<T>[][]; sent: SentMessage<T>[] };
}
