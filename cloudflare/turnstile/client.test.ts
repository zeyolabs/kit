import { afterEach, describe, expect, it, vi } from 'vitest';

import { DevTurnstileClient, TurnstileClient } from './client';

const client = () => new TurnstileClient({ secret: 'real-secret', siteKey: 'real-site' });

function siteverify(success: boolean) {
	return vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ success }));
}

const posted = (fetch: ReturnType<typeof siteverify>) =>
	Object.fromEntries(fetch.mock.calls[0]![1]!.body as URLSearchParams);

afterEach(() => vi.restoreAllMocks());

describe('TurnstileClient', () => {
	it('verifies a token with the secret and the client address', async () => {
		const fetch = siteverify(true);
		expect(await client().verify({ ip: '203.0.113.7', token: 't' })).toBe(true);
		expect(posted(fetch)).toEqual({
			remoteip: '203.0.113.7',
			response: 't',
			secret: 'real-secret',
		});
		expect(client().siteKey()).toBe('real-site');
	});

	it('is false for an empty token without a request, and for a rejected one', async () => {
		const fetch = siteverify(false);
		expect(await client().verify({ ip: null, token: '' })).toBe(false);
		expect(fetch).not.toHaveBeenCalled();
		expect(await client().verify({ ip: null, token: 'bad' })).toBe(false);
	});
});

describe('DevTurnstileClient', () => {
	it('gives the test site key and accepts any non-empty token without a request', async () => {
		const fetch = siteverify(false);
		const dev = new DevTurnstileClient();
		expect(dev.siteKey()).toBe('1x00000000000000000000AA');
		expect(await dev.verify({ ip: null, token: 't' })).toBe(true);
		expect(await dev.verify({ ip: null, token: '' })).toBe(false);
		expect(fetch).not.toHaveBeenCalled();
	});
});
