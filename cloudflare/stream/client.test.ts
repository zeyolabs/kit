import { describe, expect, it } from 'vitest';

import { StreamClient } from './client';
import { FakeStreamClient } from './testing';

const uid = '716d0e372fbed76c69e0f0c2ff10fd2f';
const now = Date.UTC(2026, 10, 22);

async function keyPair() {
	const pair = await crypto.subtle.generateKey(
		{
			hash: 'SHA-256',
			modulusLength: 2048,
			name: 'RSASSA-PKCS1-v1_5',
			publicExponent: new Uint8Array([1, 0, 1]),
		},
		true,
		['sign', 'verify']
	);
	const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
	return { publicKey: pair.publicKey, signingKey: btoa(JSON.stringify(jwk)) };
}

const fromBase64Url = (s: string) =>
	Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const decodeJson = (s: string) => JSON.parse(new TextDecoder().decode(fromBase64Url(s)));

async function client() {
	const { publicKey, signingKey } = await keyPair();
	return {
		publicKey,
		stream: new StreamClient({ customerCode: 'abc123', keyId: 'key-1', signingKey }, () => now),
	};
}

describe('StreamClient', () => {
	it('signs an RS256 token for the video that verifies with the public key', async () => {
		const { publicKey, stream } = await client();
		const [header, payload, signature] = (await stream.token(uid, 3600)).split('.');

		expect(decodeJson(header)).toEqual({ alg: 'RS256', kid: 'key-1' });
		expect(decodeJson(payload)).toEqual({ exp: now / 1000 + 3600, kid: 'key-1', sub: uid });
		const verified = await crypto.subtle.verify(
			'RSASSA-PKCS1-v1_5',
			publicKey,
			fromBase64Url(signature),
			new TextEncoder().encode(`${header}.${payload}`)
		);
		expect(verified).toBe(true);
	});

	it('puts the token in the customer iframe URL, valid for 4 hours by default', async () => {
		const { stream } = await client();
		const url = await stream.playerUrl(uid);
		const [, token] = /^https:\/\/customer-abc123\.cloudflarestream\.com\/(.+)\/iframe$/.exec(url)!;
		expect(decodeJson(token.split('.')[1]).exp).toBe(now / 1000 + 4 * 60 * 60);
	});

	it('refuses anything that is not a video uid', async () => {
		const { stream } = await client();
		await expect(stream.token('../etc')).rejects.toThrow(RangeError);
	});
});

describe('FakeStreamClient', () => {
	it('records the videos asked for', async () => {
		const fake = new FakeStreamClient();
		expect(await fake.playerUrl(uid)).toBe(`https://stream.test/${uid}/iframe`);
		expect(fake.requested).toEqual([uid]);
	});
});
