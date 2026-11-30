import { describe, expect, it } from 'vitest';

import { Crypto } from './crypto';

describe('Crypto.timingSafeEquals', () => {
	it('matches equal strings', () => {
		expect(Crypto.timingSafeEquals('abc', 'abc')).toBe(true);
		expect(Crypto.timingSafeEquals('', '')).toBe(true);
		expect(Crypto.timingSafeEquals('ünïcödé', 'ünïcödé')).toBe(true);
	});

	it('rejects unequal strings of the same length', () => {
		expect(Crypto.timingSafeEquals('abc', 'abd')).toBe(false);
		expect(Crypto.timingSafeEquals('abc', 'xbc')).toBe(false);
	});

	it('rejects strings of different lengths without throwing', () => {
		expect(Crypto.timingSafeEquals('abc', 'abcd')).toBe(false);
		expect(Crypto.timingSafeEquals('abcd', 'abc')).toBe(false);
		expect(Crypto.timingSafeEquals('', 'a')).toBe(false);
		expect(Crypto.timingSafeEquals('a', '')).toBe(false);
	});
});

describe('Crypto.getRandomSecret', () => {
	it('defaults to 32 bytes (64 hex chars)', () => {
		expect(Crypto.getRandomSecret()).toHaveLength(64);
	});

	it('respects an explicit byte length', () => {
		expect(Crypto.getRandomSecret(16)).toHaveLength(32);
	});

	it('is actually random', () => {
		expect(Crypto.getRandomSecret()).not.toBe(Crypto.getRandomSecret());
	});
});

describe('Crypto.hashSecret / verifySecret', () => {
	it('is deterministic', async () => {
		expect(await Crypto.hashSecret('a-secret')).toBe(await Crypto.hashSecret('a-secret'));
	});

	it('differs for different inputs', async () => {
		expect(await Crypto.hashSecret('a-secret')).not.toBe(await Crypto.hashSecret('another-secret'));
	});

	it('never equals the raw input', async () => {
		expect(await Crypto.hashSecret('a-secret')).not.toBe('a-secret');
	});

	it('verifySecret confirms a matching secret/hash pair', async () => {
		const secret = 'a-secret';
		expect(await Crypto.verifySecret(secret, await Crypto.hashSecret(secret))).toBe(true);
	});

	it('verifySecret rejects a mismatched secret', async () => {
		expect(await Crypto.verifySecret('wrong-secret', await Crypto.hashSecret('right-secret'))).toBe(
			false
		);
	});
});

describe('Crypto.hmacSha256', () => {
	it('matches the RFC 4231 test vector', async () => {
		expect(await Crypto.hmacSha256('Jefe', 'what do ya want for nothing?')).toBe(
			'5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843'
		);
	});

	it('depends on the key and the message', async () => {
		const base = await Crypto.hmacSha256('key', 'message');
		expect(await Crypto.hmacSha256('other', 'message')).not.toBe(base);
		expect(await Crypto.hmacSha256('key', 'other')).not.toBe(base);
	});
});

describe('Crypto.signJwt', () => {
	const fromBase64Url = (s: string) =>
		Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

	it('signs a compact RS256 JWT that verifies with the public key', async () => {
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
		const key = await Crypto.importRs256Key(btoa(JSON.stringify(jwk)));

		const jwt = await Crypto.signJwt(key, { header: { kid: 'k' }, payload: { sub: 'x' } });
		const [header, payload, signature] = jwt.split('.');

		expect(JSON.parse(new TextDecoder().decode(fromBase64Url(header)))).toEqual({
			alg: 'RS256',
			kid: 'k',
		});
		expect(JSON.parse(new TextDecoder().decode(fromBase64Url(payload)))).toEqual({ sub: 'x' });
		expect(
			await crypto.subtle.verify(
				'RSASSA-PKCS1-v1_5',
				pair.publicKey,
				fromBase64Url(signature),
				new TextEncoder().encode(`${header}.${payload}`)
			)
		).toBe(true);
	});
});

describe('Crypto.base64Url', () => {
	it('is URL-safe and unpadded', () => {
		expect(Crypto.base64Url(new Uint8Array([251, 255, 254]))).toBe('-__-');
		expect(Crypto.base64Url('a')).toBe('YQ');
	});
});
