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

/** Small crypto primitives shared across every realm that mints or verifies a secret (order
 *  links, cron/webhook headers, …), on WebCrypto so they run on any Worker. */
export const Crypto = {
	/** A fresh, random, hex-encoded secret of `byteLength` bytes (defaults to 32 — 256 bits). */
	getRandomSecret(byteLength = 32): string {
		return toHex(crypto.getRandomValues(new Uint8Array(byteLength)));
	},

	/** sha256 of a secret, hex-encoded — what's actually stored (never the raw secret), so a
	 *  leaked DB row can't be replayed. Pair with `verifySecret` to check one back. */
	async hashSecret(secret: string): Promise<string> {
		return toHex(await sha256(secret));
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
};
