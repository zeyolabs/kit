import { verifyAuthenticationResponse, verifyRegistrationResponse } from '@simplewebauthn/server';
import {
	cose,
	COSEALG,
	decodeClientDataJSON,
	decodeCredentialPublicKey,
	isoBase64URL,
	isoCBOR,
} from '@simplewebauthn/server/helpers';
import { z } from 'zod';

import type { AuthUser } from '../../sign-in';

// WebAuthn passkeys, verified server-side with @simplewebauthn/server (WebCrypto, runs on
// Workers). Only what a passkey sign-in needs: no attestation (we ask for `none` and never trust
// a vendor's chain), user verification required, ES256 and RS256 keys. Options and responses
// travel as the WebAuthn JSON forms, so the browser side is
// `PublicKeyCredential.parse*OptionsFromJSON` and `credential.toJSON()` (see `client.ts`).

const ALGORITHMS = [COSEALG.ES256, COSEALG.RS256];

/** Adding a passkey needs a session signed in this recently, so a stolen session cookie can't
 *  quietly plant a lasting credential. */
const FRESH_SESSION_MS = 15 * 60 * 1000;

/** The relying party: where the ceremony runs. `id` is the hostname (`origin` without scheme). */
export type RelyingParty = { id: string; name: string; origin: string };

export class PasskeyError extends Error {
	override name = 'PasskeyError';
}

export const RegistrationResponse = z.object({
	id: z.string().min(1).max(1024),
	rawId: z.string().min(1).max(1024),
	response: z.object({
		attestationObject: z.string().min(1),
		clientDataJSON: z.string().min(1),
		transports: z.array(z.string().max(32)).max(8).optional(),
	}),
	type: z.literal('public-key'),
});
export type RegistrationResponse = z.infer<typeof RegistrationResponse>;

export const AuthenticationResponse = z.object({
	id: z.string().min(1).max(1024),
	rawId: z.string().min(1).max(1024),
	response: z.object({
		authenticatorData: z.string().min(1),
		clientDataJSON: z.string().min(1),
		signature: z.string().min(1),
		userHandle: z.string().nullish(),
	}),
	type: z.literal('public-key'),
});
export type AuthenticationResponse = z.infer<typeof AuthenticationResponse>;

/** A fresh challenge, base64url. The caller keeps it (a short-lived cookie) until the response. */
function newChallenge(): string {
	return isoBase64URL.fromBuffer(crypto.getRandomValues(new Uint8Array(32)));
}

/** `PublicKeyCredentialCreationOptionsJSON` for adding a passkey to `user`. */
function registrationOptions(
	rp: RelyingParty,
	user: AuthUser,
	challenge: string,
	existingIds: string[]
) {
	return {
		attestation: 'none',
		authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
		challenge,
		excludeCredentials: existingIds.map((id) => ({ id, type: 'public-key' })),
		pubKeyCredParams: ALGORITHMS.map((alg) => ({ alg, type: 'public-key' })),
		rp: { id: rp.id, name: rp.name },
		timeout: 120_000,
		user: {
			displayName: user.email,
			id: isoBase64URL.fromUTF8String(String(user.id)),
			name: user.email,
		},
	};
}

/** `PublicKeyCredentialRequestOptionsJSON` for a username-less (discoverable) sign-in. */
function authenticationOptions(rp: RelyingParty, challenge: string) {
	return {
		allowCredentials: [],
		challenge,
		rpId: rp.id,
		timeout: 120_000,
		userVerification: 'required',
	};
}

/** The DER INTEGERs of a PKCS#1 `RSAPublicKey` (`SEQUENCE { n, e }`), without sign padding. */
function readPkcs1(der: Uint8Array): [Uint8Array, Uint8Array] {
	let at = 0;
	const length = () => {
		const first = der[at++]!;
		if (first < 0x80) return first;
		let value = 0;
		for (let i = 0; i < (first & 0x7f); i++) value = (value << 8) | der[at++]!;
		return value;
	};
	const integer = () => {
		if (der[at++] !== 0x02) throw new PasskeyError('Malformed stored key');
		const size = length();
		let bytes = der.slice(at, at + size);
		at += size;
		while (bytes.length > 1 && bytes[0] === 0) bytes = bytes.slice(1);
		return bytes;
	};
	if (der[at++] !== 0x30) throw new PasskeyError('Malformed stored key');
	length();
	return [integer(), integer()];
}

/** The stored key as COSE. Passkeys saved before the switch to @simplewebauthn hold an
 *  uncompressed P-256 point (ES256) or PKCS#1 bytes (RS256); newer ones are COSE already. */
function coseKey(algorithm: number, stored: Uint8Array): Uint8Array {
	const isCborMap = stored[0]! >= 0xa0 && stored[0]! <= 0xbf;
	if (isCborMap) return stored;
	if (algorithm === COSEALG.ES256 && stored[0] === 0x04 && stored.length === 65) {
		return isoCBOR.encode(
			new Map<number, number | Uint8Array>([
				[cose.COSEKEYS.alg, COSEALG.ES256],
				[cose.COSEKEYS.crv, cose.COSECRV.P256],
				[cose.COSEKEYS.kty, cose.COSEKTY.EC2],
				[cose.COSEKEYS.x, stored.slice(1, 33)],
				[cose.COSEKEYS.y, stored.slice(33)],
			])
		);
	}
	if (algorithm === COSEALG.RS256 && stored[0] === 0x30) {
		const [n, e] = readPkcs1(stored);
		return isoCBOR.encode(
			new Map<number, number | Uint8Array>([
				[cose.COSEKEYS.alg, COSEALG.RS256],
				[cose.COSEKEYS.e, e],
				[cose.COSEKEYS.kty, cose.COSEKTY.RSA],
				[cose.COSEKEYS.n, n],
			])
		);
	}
	throw new PasskeyError('Unsupported stored key');
}

/** Rejects a ceremony run inside another site's iframe. The library only does when the browser
 *  sends `topOrigin`, which Safari doesn't. */
function rejectCrossOrigin(clientDataJSON: string) {
	let crossOrigin: boolean | undefined;
	try {
		({ crossOrigin } = decodeClientDataJSON(clientDataJSON));
	} catch {
		throw new PasskeyError('Malformed clientDataJSON');
	}
	if (crossOrigin) throw new PasskeyError('Cross-origin ceremony');
}

/** The library's own errors become `PasskeyError`s, which callers turn into a 400. */
async function verified<T>(run: () => Promise<T>): Promise<T> {
	try {
		return await run();
	} catch (err) {
		if (err instanceof PasskeyError) throw err;
		throw new PasskeyError(err instanceof Error ? err.message : 'Verification failed');
	}
}

/** Verifies a registration response and returns the credential to store (its COSE public key). */
async function verifyRegistration(
	response: RegistrationResponse,
	challenge: string,
	rp: RelyingParty
) {
	rejectCrossOrigin(response.response.clientDataJSON);
	const result = await verified(() =>
		verifyRegistrationResponse({
			expectedChallenge: challenge,
			expectedOrigin: rp.origin,
			expectedRPID: rp.id,
			requireUserVerification: true,
			response: { ...response, clientExtensionResults: {} },
			supportedAlgorithmIDs: ALGORITHMS,
		})
	);
	if (!result.verified) throw new PasskeyError('Registration not verified');
	const { credential } = result.registrationInfo;
	if (credential.id !== response.rawId) throw new PasskeyError('Credential id mismatch');
	const algorithm = Number(decodeCredentialPublicKey(credential.publicKey).get(cose.COSEKEYS.alg));
	if (!ALGORITHMS.includes(algorithm)) throw new PasskeyError('Unsupported algorithm');
	const transports = (response.response.transports ?? []).join(',');
	return {
		algorithm,
		id: credential.id,
		publicKey: credential.publicKey,
		signCount: credential.counter,
		transports,
	};
}

/** Verifies a sign-in response against the stored passkey; returns the new signature counter. */
async function verifyAuthentication(
	response: AuthenticationResponse,
	challenge: string,
	rp: RelyingParty,
	stored: { algorithm: number; id: string; publicKey: Uint8Array; signCount: number }
): Promise<number> {
	rejectCrossOrigin(response.response.clientDataJSON);
	const result = await verified(() =>
		verifyAuthenticationResponse({
			credential: {
				counter: stored.signCount,
				id: stored.id,
				publicKey: new Uint8Array(coseKey(stored.algorithm, stored.publicKey)),
			},
			expectedChallenge: challenge,
			expectedOrigin: rp.origin,
			expectedRPID: rp.id,
			requireUserVerification: true,
			response: {
				...response,
				clientExtensionResults: {},
				response: { ...response.response, userHandle: response.response.userHandle ?? undefined },
			},
		})
	);
	if (!result.verified) throw new PasskeyError('Bad signature');
	return result.authenticationInfo.newCounter;
}

export const Passkeys = {
	authenticationOptions,
	FRESH_SESSION_MS,
	newChallenge,
	registrationOptions,
	verifyAuthentication,
	verifyRegistration,
};
