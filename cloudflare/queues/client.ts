// Cloudflare's sendBatch limits: 100 messages and 256 KB per call; the byte cap leaves room for
// per-message overhead.
const MAX_BATCH_MESSAGES = 100;
const MAX_BATCH_BYTES = 200_000;

export type QueueSendOptions = { delaySeconds?: number };

export interface IQueueClient<T> {
	send(body: T, options?: QueueSendOptions): Promise<void>;
	sendAll(bodies: T[], options?: QueueSendOptions): Promise<void>;
}

/** Producer over a queue binding. `sendAll` splits any number of messages into `sendBatch`
 *  calls within Cloudflare's limits, in order. */
export class QueueClient<T> implements IQueueClient<T> {
	constructor(private readonly queue: Queue<T>) {}

	/** Groups `bodies` into `sendBatch`-sized runs, by count and JSON size. */
	static batches<T>(bodies: T[]): T[][] {
		const out: T[][] = [];
		let current: T[] = [];
		let bytes = 0;
		for (const body of bodies) {
			const size = JSON.stringify(body).length;
			if (
				current.length &&
				(current.length >= MAX_BATCH_MESSAGES || bytes + size > MAX_BATCH_BYTES)
			) {
				out.push(current);
				current = [];
				bytes = 0;
			}
			current.push(body);
			bytes += size;
		}
		if (current.length) out.push(current);
		return out;
	}

	async send(body: T, options?: QueueSendOptions): Promise<void> {
		await this.queue.send(body, options);
	}

	async sendAll(bodies: T[], options?: QueueSendOptions): Promise<void> {
		for (const batch of QueueClient.batches(bodies)) {
			await this.queue.sendBatch(batch.map((body) => ({ body, ...options })));
		}
	}
}
