export interface IStreamClient {
	/** Iframe player URL for one video, signed. Call only after checking the viewer may watch it. */
	playerUrl(uid: string, options?: { ttlSeconds?: number }): Promise<string>;
}

export type StreamConfig = {
	/** Your Stream customer code: the `customer-<code>.cloudflarestream.com` subdomain. */
	customerCode: string;
	/** Id of the signing key made in the Stream dashboard (not secret). */
	keyId: string;
	/** That key's private JWK, base64 of the JSON the API returns. */
	signingKey: string;
};

const DEFAULT_TTL_SECONDS = 4 * 60 * 60;
const VIDEO_UID = /^[0-9a-f]{32}$/;

const base64Url = (bytes: ArrayBuffer | Uint8Array) =>
	btoa(String.fromCharCode(...new Uint8Array(bytes)))
		.replace(/\+/g, '-')
		.replace(/\//g, '_')
		.replace(/=+$/, '');

const encodeJson = (value: unknown) => base64Url(new TextEncoder().encode(JSON.stringify(value)));

/**
 * Cloudflare Stream videos that require signed URLs. Tokens are signed here with the private key,
 * so playing needs no API call. No ambient context: the key is passed in.
 */
export class StreamClient implements IStreamClient {
	private key: null | Promise<CryptoKey> = null;

	/** `now` is injectable so tests can pin `exp`. */
	constructor(
		private readonly config: StreamConfig,
		private readonly now: () => number = Date.now
	) {}

	async playerUrl(uid: string, { ttlSeconds = DEFAULT_TTL_SECONDS } = {}): Promise<string> {
		const token = await this.token(uid, ttlSeconds);
		return `https://customer-${this.config.customerCode}.cloudflarestream.com/${token}/iframe`;
	}

	/** Stream's self-signed JWT: RS256, `sub` is the video uid, `kid` the signing key. */
	async token(uid: string, ttlSeconds = DEFAULT_TTL_SECONDS): Promise<string> {
		if (!VIDEO_UID.test(uid)) throw new RangeError(`bad Stream video uid ${uid}`);
		const { keyId } = this.config;
		const header = encodeJson({ alg: 'RS256', kid: keyId });
		const payload = encodeJson({
			exp: Math.floor(this.now() / 1000) + ttlSeconds,
			kid: keyId,
			sub: uid,
		});
		const signature = await crypto.subtle.sign(
			'RSASSA-PKCS1-v1_5',
			await this.signingKey(),
			new TextEncoder().encode(`${header}.${payload}`)
		);
		return `${header}.${payload}.${base64Url(signature)}`;
	}

	private signingKey(): Promise<CryptoKey> {
		this.key ??= crypto.subtle.importKey(
			'jwk',
			JSON.parse(atob(this.config.signingKey)),
			{ hash: 'SHA-256', name: 'RSASSA-PKCS1-v1_5' },
			false,
			['sign']
		);
		return this.key;
	}
}
