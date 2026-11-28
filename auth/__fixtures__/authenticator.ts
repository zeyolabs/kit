import { isoBase64URL } from '@simplewebauthn/server/helpers';

import type {
	AuthenticationResponse,
	RegistrationResponse,
	RelyingParty,
} from '../sessions/passkeys/passkeys';

// A software ES256 or RS256 authenticator: just enough CBOR, authenticator data and DER to drive
// the passkey ceremonies in tests with real WebCrypto signatures.

type Cbor = Cbor[] | number | string | Uint8Array | { entries: [Cbor, Cbor][] };

function head(major: number, value: number): number[] {
	if (value < 24) return [(major << 5) | value];
	if (value < 0x100) return [(major << 5) | 24, value];
	if (value < 0x10000) return [(major << 5) | 25, value >> 8, value & 0xff];
	return [
		(major << 5) | 26,
		(value >>> 24) & 0xff,
		(value >> 16) & 0xff,
		(value >> 8) & 0xff,
		value & 0xff,
	];
}

function cbor(value: Cbor): number[] {
	if (typeof value === 'number') return value >= 0 ? head(0, value) : head(1, -1 - value);
	if (typeof value === 'string') {
		const bytes = new TextEncoder().encode(value);
		return [...head(3, bytes.length), ...bytes];
	}
	if (value instanceof Uint8Array) return [...head(2, value.length), ...value];
	if (Array.isArray(value)) return [...head(4, value.length), ...value.flatMap(cbor)];
	return [
		...head(5, value.entries.length),
		...value.entries.flatMap(([k, v]) => [...cbor(k), ...cbor(v)]),
	];
}

const concat = (...parts: (number[] | Uint8Array)[]) =>
	new Uint8Array(parts.flatMap((p) => [...p]));

/** IEEE P1363 `r||s` (what WebCrypto returns) to the DER form authenticators send. */
function toDer(signature: Uint8Array): Uint8Array {
	const int = (bytes: Uint8Array) => {
		let i = 0;
		while (i < bytes.length - 1 && bytes[i] === 0) i++;
		const trimmed = [...bytes.slice(i)];
		if (trimmed[0] & 0x80) trimmed.unshift(0);
		return [0x02, trimmed.length, ...trimmed];
	};
	const body = [...int(signature.slice(0, 32)), ...int(signature.slice(32))];
	return new Uint8Array([0x30, body.length, ...body]);
}

const b64 = (bytes: Uint8Array) => isoBase64URL.fromBuffer(new Uint8Array(bytes));

/** A DER length: short form below 128, else the 0x8N byte-count form. */
function derLength(length: number): number[] {
	if (length < 0x80) return [length];
	const bytes: number[] = [];
	for (let v = length; v > 0; v >>= 8) bytes.unshift(v & 0xff);
	return [0x80 | bytes.length, ...bytes];
}

/** PKCS#1 `RSAPublicKey` DER, the format RS256 passkeys were stored in before COSE. */
function pkcs1(n: Uint8Array, e: Uint8Array): Uint8Array {
	const int = (bytes: Uint8Array) => {
		const body = bytes[0]! & 0x80 ? [0, ...bytes] : [...bytes];
		return [0x02, ...derLength(body.length), ...body];
	};
	const body = [...int(n), ...int(e)];
	return new Uint8Array([0x30, ...derLength(body.length), ...body]);
}

type Algorithm = 'ES256' | 'RS256';

export class TestAuthenticator {
	counter = 0;
	readonly credentialId = crypto.getRandomValues(new Uint8Array(16));
	flags = 0x01 | 0x04; // user present + verified
	get id() {
		return b64(this.credentialId);
	}

	private constructor(
		private readonly keys: CryptoKeyPair,
		readonly algorithm: Algorithm
	) {}

	static async create(algorithm: Algorithm = 'ES256') {
		const params =
			algorithm === 'ES256'
				? { name: 'ECDSA', namedCurve: 'P-256' }
				: {
						hash: 'SHA-256',
						modulusLength: 2048,
						name: 'RSASSA-PKCS1-v1_5',
						publicExponent: new Uint8Array([1, 0, 1]),
					};
		const keys = (await crypto.subtle.generateKey(params, true, [
			'sign',
			'verify',
		])) as CryptoKeyPair;
		return new TestAuthenticator(keys, algorithm);
	}

	/** Whether the public key's x or y coordinate starts with a zero byte. */
	async hasLeadingZeroCoordinate(): Promise<boolean> {
		const raw = new Uint8Array(await crypto.subtle.exportKey('raw', this.keys.publicKey));
		return raw[1] === 0 || raw[33] === 0;
	}

	/** The public key in the pre-COSE stored format: a SEC1 point (ES256) or PKCS#1 (RS256). */
	async legacyPublicKey(): Promise<Uint8Array> {
		if (this.algorithm === 'ES256') {
			return new Uint8Array(await crypto.subtle.exportKey('raw', this.keys.publicKey));
		}
		const { e, n } = await this.rsaJwk();
		return pkcs1(n, e);
	}

	async register(challenge: string, rp: RelyingParty): Promise<RegistrationResponse> {
		const coseKey = await this.coseKey();
		const authData = concat(
			await this.rpIdHash(rp.id),
			[this.flags | 0x40],
			this.counterBytes(),
			new Uint8Array(16),
			[0, this.credentialId.length],
			this.credentialId,
			coseKey
		);
		const attestationObject = new Uint8Array(
			cbor({
				entries: [
					['fmt', 'none'],
					['attStmt', { entries: [] }],
					['authData', authData],
				],
			})
		);
		return {
			id: this.id,
			rawId: this.id,
			response: {
				attestationObject: b64(attestationObject),
				clientDataJSON: b64(this.clientData('webauthn.create', challenge, rp.origin)),
				transports: ['internal'],
			},
			type: 'public-key',
		};
	}

	async signIn(
		challenge: string,
		rp: RelyingParty,
		overrides: { origin?: string; rpId?: string } = {}
	): Promise<AuthenticationResponse> {
		const authData = concat(
			await this.rpIdHash(overrides.rpId ?? rp.id),
			[this.flags],
			this.counterBytes()
		);
		const clientDataJSON = this.clientData(
			'webauthn.get',
			challenge,
			overrides.origin ?? rp.origin
		);
		const clientHash = new Uint8Array(await crypto.subtle.digest('SHA-256', clientDataJSON));
		const message = concat(authData, clientHash);
		const signature =
			this.algorithm === 'ES256'
				? toDer(
						new Uint8Array(
							await crypto.subtle.sign(
								{ hash: 'SHA-256', name: 'ECDSA' },
								this.keys.privateKey,
								message
							)
						)
					)
				: new Uint8Array(
						await crypto.subtle.sign('RSASSA-PKCS1-v1_5', this.keys.privateKey, message)
					);
		return {
			id: this.id,
			rawId: this.id,
			response: {
				authenticatorData: b64(authData),
				clientDataJSON: b64(clientDataJSON),
				signature: b64(signature),
				userHandle: null,
			},
			type: 'public-key',
		};
	}

	private clientData(type: string, challenge: string, origin: string) {
		return new TextEncoder().encode(JSON.stringify({ challenge, origin, type }));
	}

	private async coseKey(): Promise<number[]> {
		if (this.algorithm === 'RS256') {
			const { e, n } = await this.rsaJwk();
			return cbor({
				entries: [
					[1, 3],
					[3, -257],
					[-1, n],
					[-2, e],
				],
			});
		}
		const raw = new Uint8Array(await crypto.subtle.exportKey('raw', this.keys.publicKey));
		return cbor({
			entries: [
				[1, 2],
				[3, -7],
				[-1, 1],
				[-2, raw.slice(1, 33)],
				[-3, raw.slice(33, 65)],
			],
		});
	}

	private counterBytes() {
		const c = this.counter;
		return [(c >>> 24) & 0xff, (c >> 16) & 0xff, (c >> 8) & 0xff, c & 0xff];
	}

	private async rpIdHash(rpId: string) {
		return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rpId)));
	}

	private async rsaJwk() {
		const jwk = await crypto.subtle.exportKey('jwk', this.keys.publicKey);
		return { e: isoBase64URL.toBuffer(jwk.e!), n: isoBase64URL.toBuffer(jwk.n!) };
	}
}
