const encoder = new TextEncoder();

const toHex = (bytes: Uint8Array) =>
	Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

async function sha256(value: string): Promise<Uint8Array> {
	return new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
}

/** Compares in time that depends only on the length, never on where the bytes first differ. */
function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
	if (a.length !== b.length) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
	return diff === 0;
}

const base64Url = (input: ArrayBuffer | string | Uint8Array) =>
	btoa(
		String.fromCharCode(
			...(typeof input === 'string' ? encoder.encode(input) : new Uint8Array(input))
		)
	)
		.replace(/\+/g, '-')
		.replace(/\//g, '_')
		.replace(/=+$/, '');

const RS256 = { hash: 'SHA-256', name: 'RSASSA-PKCS1-v1_5' } as const;

/** Small crypto primitives shared across every realm that mints or verifies a secret (order
 *  links, cron/webhook headers, …), on WebCrypto so they run on any Worker. */
export const Crypto = {
	/** URL-safe base64 without padding (RFC 4648 §5), as JWTs use. Strings are encoded as UTF-8. */
	base64Url,

	/** A fresh, random, hex-encoded secret of `byteLength` bytes (defaults to 32 — 256 bits). */
	getRandomSecret(byteLength = 32): string {
		return toHex(crypto.getRandomValues(new Uint8Array(byteLength)));
	},

	/** sha256 of a secret, hex-encoded — what's actually stored (never the raw secret), so a
	 *  leaked DB row can't be replayed. Pair with `verifySecret` to check one back. */
	async hashSecret(secret: string): Promise<string> {
		return toHex(await sha256(secret));
	},

	/** HMAC-SHA256 of `message` under `key`, hex-encoded. For values too short to resist an offline
	 *  guess if a row leaks (a 6-character code): without the server-side `key`, the stored digest
	 *  can't be brute-forced. Compare digests with `timingSafeEquals`. */
	async hmacSha256(key: string, message: string): Promise<string> {
		const cryptoKey = await crypto.subtle.importKey(
			'raw',
			encoder.encode(key),
			{ hash: 'SHA-256', name: 'HMAC' },
			false,
			['sign']
		);
		return toHex(
			new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, encoder.encode(message)))
		);
	},

	/** Constant-time string compare for secret-guarded routes/webhooks (a cron-secret header, a
	 *  webhook's clientState, …). Returns `false` (never throws) on a length mismatch, so this is
	 *  safe on arbitrary header/query input. */
	timingSafeEquals(a: string, b: string): boolean {
		return constantTimeEqual(encoder.encode(a), encoder.encode(b));
	},

	/** Constant-time check that `secret` hashes to `hash` (as produced by `hashSecret`) — never a
	 *  plain `===` on the derived hash, or a failed check's timing could leak how many leading
	 *  bytes matched. */
	async verifySecret(secret: string, hash: string): Promise<boolean> {
		return constantTimeEqual(encoder.encode(await Crypto.hashSecret(secret)), encoder.encode(hash));
	},

	/** A private RSA key from its JWK (as JSON, base64-encoded: one env-safe string), for `signJwt`. */
	importRs256Key(jwkBase64: string): Promise<CryptoKey> {
		return crypto.subtle.importKey('jwk', JSON.parse(atob(jwkBase64)), RS256, false, ['sign']);
	},

	/** A compact RS256 JWT: the header gets `alg`, the payload is signed as given. */
	async signJwt(
		key: CryptoKey,
		{ header, payload }: { header: Record<string, unknown>; payload: Record<string, unknown> }
	): Promise<string> {
		const unsigned = `${base64Url(JSON.stringify({ ...header, alg: 'RS256' }))}.${base64Url(JSON.stringify(payload))}`;
		const signature = await crypto.subtle.sign(RS256.name, key, encoder.encode(unsigned));
		return `${unsigned}.${base64Url(signature)}`;
	},
};
