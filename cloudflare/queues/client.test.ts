import { describe, expect, it } from 'vitest';

import { mockQueue } from '../workers/testing';
import { QueueClient } from './client';

describe('QueueClient', () => {
	it('sends one message with its options', async () => {
		const queue = mockQueue<{ n: number }>();
		await new QueueClient(queue).send({ n: 1 }, { delaySeconds: 5 });
		expect(queue.sent).toEqual([{ body: { n: 1 }, delaySeconds: 5 }]);
	});

	it('splits sendAll at 100 messages, in order', async () => {
		const queue = mockQueue<number>();
		await new QueueClient(queue).sendAll(Array.from({ length: 250 }, (_, i) => i));
		expect(queue.batches.map((b) => b.length)).toEqual([100, 100, 50]);
		expect(queue.sent.map((m) => m.body)).toEqual(Array.from({ length: 250 }, (_, i) => i));
	});

	it('splits by size before the 256 KB cap', () => {
		const big = 'x'.repeat(90_000);
		expect(QueueClient.batches([big, big, big]).map((b) => b.length)).toEqual([2, 1]);
	});

	it('sends nothing for no messages', async () => {
		const queue = mockQueue<number>();
		await new QueueClient(queue).sendAll([]);
		expect(queue.batches).toEqual([]);
	});
});
