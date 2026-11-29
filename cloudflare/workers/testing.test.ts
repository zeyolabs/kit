import { beforeEach, describe, expect, it } from 'vitest';

import { mockDurableObjectStorage, mockQueue, mockR2Bucket } from './testing';

describe('mockDurableObjectStorage', () => {
	const storage = mockDurableObjectStorage();
	beforeEach(() => storage.reset());

	it('returns undefined for a missing key', async () => {
		await expect(storage.get('missing')).resolves.toBeUndefined();
	});

	it('round-trips a single key', async () => {
		await storage.put('a', { n: 1 });
		await expect(storage.get<{ n: number }>('a')).resolves.toEqual({ n: 1 });
	});

	it('put(entries) sets multiple keys at once', async () => {
		await storage.put({ a: 1, b: 2 });
		await expect(storage.get<number>(['a', 'b', 'missing'])).resolves.toEqual(
			new Map([
				['a', 1],
				['b', 2],
			])
		);
	});

	it('list() returns all keys sorted lexicographically', async () => {
		await storage.put('b', 2);
		await storage.put('a', 1);
		await storage.put('c', 3);
		await expect(storage.list<number>()).resolves.toEqual(
			new Map([
				['a', 1],
				['b', 2],
				['c', 3],
			])
		);
	});

	it('list({prefix}) filters to matching keys only', async () => {
		await storage.put('slot:1', 'x');
		await storage.put('slot:2', 'y');
		await storage.put('other:1', 'z');
		await expect(storage.list({ prefix: 'slot:' })).resolves.toEqual(
			new Map([
				['slot:1', 'x'],
				['slot:2', 'y'],
			])
		);
	});

	it('list({reverse: true}) reverses order', async () => {
		await storage.put('a', 1);
		await storage.put('b', 2);
		const result = await storage.list<number>({ reverse: true });
		expect([...result.keys()]).toEqual(['b', 'a']);
	});

	it('list({limit}) caps the result count', async () => {
		await storage.put('a', 1);
		await storage.put('b', 2);
		await storage.put('c', 3);
		await expect(storage.list<number>({ limit: 2 })).resolves.toEqual(
			new Map([
				['a', 1],
				['b', 2],
			])
		);
	});

	it('reset() clears all rows', async () => {
		await storage.put('a', 1);
		storage.reset();
		await expect(storage.get('a')).resolves.toBeUndefined();
	});

	it('throws for an unimplemented method instead of silently no-opping', () => {
		expect(() => storage.deleteAll()).toThrow(/not implemented/);
	});

	it('getAlarm() returns null until one is set', async () => {
		await expect(storage.getAlarm()).resolves.toBeNull();
	});

	it('setAlarm()/getAlarm() round-trip a timestamp, in both Date and number form', async () => {
		await storage.setAlarm(1000);
		await expect(storage.getAlarm()).resolves.toBe(1000);
		await storage.setAlarm(new Date(2000));
		await expect(storage.getAlarm()).resolves.toBe(2000);
	});

	it('deleteAlarm() clears it', async () => {
		await storage.setAlarm(1000);
		await storage.deleteAlarm();
		await expect(storage.getAlarm()).resolves.toBeNull();
	});

	it('reset() also clears the alarm', async () => {
		await storage.setAlarm(1000);
		storage.reset();
		await expect(storage.getAlarm()).resolves.toBeNull();
	});
});

describe('mockR2Bucket', () => {
	it('stores, reads, lists by prefix and deletes', async () => {
		const bucket = mockR2Bucket();
		await bucket.put('a/1.txt', 'one');
		await bucket.put('a/2.txt', new TextEncoder().encode('two'));
		await bucket.put('b/3.txt', 'three');

		expect(new TextDecoder().decode(await (await bucket.get('a/1.txt'))!.arrayBuffer())).toBe(
			'one'
		);
		expect((await bucket.head('a/2.txt'))?.size).toBe(3);
		expect((await bucket.list({ prefix: 'a/' })).objects.map((o) => o.key)).toEqual([
			'a/1.txt',
			'a/2.txt',
		]);

		await bucket.delete(['a/1.txt', 'a/2.txt']);
		expect(await bucket.get('a/1.txt')).toBeNull();
		expect([...bucket.objects.keys()]).toEqual(['b/3.txt']);
	});

	it('throws on methods it does not implement', () => {
		expect(() => mockR2Bucket().createMultipartUpload('k')).toThrow('not implemented');
	});
});

describe('mockQueue', () => {
	it('records sends and batches, keeping only the options given', async () => {
		const queue = mockQueue<{ n: number }>();
		await queue.send({ n: 1 }, { delaySeconds: 5 });
		await queue.sendBatch([{ body: { n: 2 } }, { body: { n: 3 }, delaySeconds: 1 }]);

		expect(queue.sent).toEqual([
			{ body: { n: 1 }, delaySeconds: 5 },
			{ body: { n: 2 } },
			{ body: { n: 3 }, delaySeconds: 1 },
		]);
		expect(queue.batches).toEqual([[{ body: { n: 2 } }, { body: { n: 3 }, delaySeconds: 1 }]]);
	});
});
