import { Crypto } from '../utils/crypto';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const LENGTH = 6;

export const Codes = {
	/** Wrong guesses one code survives, however many requests they come in: 5 of 2^30. */
	ATTEMPTS: 5,
	MAX_LIVE: 3,
	TTL_MS: 10 * 60 * 1000,

	/** HMAC under a server-side key: 30 bits can't resist an offline guess if a row leaks. */
	digest(secret: string, id: string, code: string): Promise<string> {
		return Crypto.hmacSha256(secret, `${id}:${code}`);
	},

	/** Six characters of a 32-symbol alphabet without look-alikes: 30 bits, no modulo bias. */
	generate(): string {
		const bytes = crypto.getRandomValues(new Uint8Array(LENGTH));
		return Array.from(bytes, (byte) => ALPHABET[byte & 31]).join('');
	},

	/** Case, spaces and dashes don't matter when typing a code. */
	normalise(input: unknown): string {
		return String(input ?? '')
			.toUpperCase()
			.replace(/[\s-]/g, '');
	},
};
