import { beforeEach, describe, expect, it } from 'vitest';

import type { AuthDb } from '../../config';
import type { AuthUser } from '../sessions';

import { TestAuthenticator } from '../../__fixtures__/authenticator';
import { createTestDb } from '../../__fixtures__/db';
import { UserService } from '../../users';
import { PasskeyService } from '../passkey-service';
import { PasskeyError, type RelyingParty } from './passkeys';
import { Passkeys } from './passkeys';

const rp: RelyingParty = {
	id: 'app.example.com',
	name: 'Example',
	origin: 'https://app.example.com',
};

let db: AuthDb;
let users: UserService;
let credentials: PasskeyService;
let user: AuthUser;
let authenticator: TestAuthenticator;

beforeEach(async () => {
	db = await createTestDb();
	users = new UserService(db);
	credentials = new PasskeyService(db);
	user = await users.findOrCreate('ada@example.com');
	authenticator = await TestAuthenticator.create();
});

async function registered() {
	const challenge = Passkeys.newChallenge();
	const credential = await Passkeys.verifyRegistration(
		await authenticator.register(challenge, rp),
		challenge,
		rp
	);
	await credentials.save(user.id, 'Laptop', credential);
	return (await credentials.find(credential.id))!;
}

describe('registration', () => {
	it('stores a verified ES256 passkey', async () => {
		const stored = await registered();
		expect(stored).toMatchObject({
			algorithm: -7,
			id: authenticator.id,
			name: 'Laptop',
			userId: user.id,
		});
		expect(await credentials.list(user.id)).toHaveLength(1);
	});

	it('rejects a different challenge, origin or RP', async () => {
		const challenge = Passkeys.newChallenge();
		const response = await authenticator.register(challenge, rp);
		await expect(
			Passkeys.verifyRegistration(response, Passkeys.newChallenge(), rp)
		).rejects.toThrow(PasskeyError);
		await expect(
			Passkeys.verifyRegistration(response, challenge, { ...rp, origin: 'https://evil.example' })
		).rejects.toThrow(PasskeyError);
		await expect(
			Passkeys.verifyRegistration(response, challenge, { ...rp, id: 'example.org' })
		).rejects.toThrow(PasskeyError);
	});

	it('requires user verification', async () => {
		authenticator.flags = 0x01;
		const challenge = Passkeys.newChallenge();
		const response = await authenticator.register(challenge, rp);
		await expect(Passkeys.verifyRegistration(response, challenge, rp)).rejects.toThrow(
			PasskeyError
		);
	});

	it('lists existing passkeys as excluded', () => {
		const options = Passkeys.registrationOptions(rp, user, Passkeys.newChallenge(), ['abc']);
		expect(options.excludeCredentials).toEqual([{ id: 'abc', type: 'public-key' }]);
		expect(options.authenticatorSelection.userVerification).toBe('required');
	});
});

describe('authentication', () => {
	it('verifies a real signature', async () => {
		const stored = await registered();
		const challenge = Passkeys.newChallenge();
		const response = await authenticator.signIn(challenge, rp);
		expect(await Passkeys.verifyAuthentication(response, challenge, rp, stored)).toBe(0);
	});

	it('rejects a signature from another key', async () => {
		const stored = await registered();
		const other = await TestAuthenticator.create();
		const challenge = Passkeys.newChallenge();
		const response = await other.signIn(challenge, rp);
		await expect(Passkeys.verifyAuthentication(response, challenge, rp, stored)).rejects.toThrow(
			PasskeyError
		);
	});

	it('rejects a replayed challenge, wrong origin or wrong RP', async () => {
		const stored = await registered();
		const challenge = Passkeys.newChallenge();
		const response = await authenticator.signIn(challenge, rp);
		await expect(
			Passkeys.verifyAuthentication(response, Passkeys.newChallenge(), rp, stored)
		).rejects.toThrow(PasskeyError);
		const phished = await authenticator.signIn(challenge, rp, { origin: 'https://evil.example' });
		await expect(Passkeys.verifyAuthentication(phished, challenge, rp, stored)).rejects.toThrow(
			PasskeyError
		);
		const otherRp = await authenticator.signIn(challenge, rp, { rpId: 'evil.example' });
		await expect(Passkeys.verifyAuthentication(otherRp, challenge, rp, stored)).rejects.toThrow(
			PasskeyError
		);
	});

	it('rejects a counter that does not move forward', async () => {
		const stored = await registered();
		authenticator.counter = 5;
		const challenge = Passkeys.newChallenge();
		const response = await authenticator.signIn(challenge, rp);
		expect(await Passkeys.verifyAuthentication(response, challenge, rp, stored)).toBe(5);
		await expect(
			Passkeys.verifyAuthentication(response, challenge, rp, { ...stored, signCount: 5 })
		).rejects.toThrow(PasskeyError);
	});
});

describe('keys whose coordinate starts with a zero byte', () => {
	it('still verify (about 1 in 128 real keys)', async () => {
		let unusual: null | TestAuthenticator = null;
		for (let i = 0; i < 2000 && !unusual; i++) {
			const candidate = await TestAuthenticator.create();
			if (await candidate.hasLeadingZeroCoordinate()) unusual = candidate;
		}
		expect(unusual).not.toBeNull();
		const challenge = Passkeys.newChallenge();
		const credential = await Passkeys.verifyRegistration(
			await unusual!.register(challenge, rp),
			challenge,
			rp
		);
		const login = Passkeys.newChallenge();
		const response = await unusual!.signIn(login, rp);
		expect(
			await Passkeys.verifyAuthentication(response, login, rp, { ...credential, signCount: 0 })
		).toBe(0);
	});
});

describe('Passkeys.delete', () => {
	it("only deletes the user's own passkey", async () => {
		const stored = await registered();
		const other = await users.findOrCreate('eve@example.com');
		expect(await credentials.delete(other.id, stored.id)).toBe(false);
		expect(await credentials.delete(user.id, stored.id)).toBe(true);
		expect(await credentials.find(stored.id)).toBeNull();
	});
});

describe('RS256 passkeys', () => {
	it('register and sign in', async () => {
		const rsa = await TestAuthenticator.create('RS256');
		const challenge = Passkeys.newChallenge();
		const credential = await Passkeys.verifyRegistration(
			await rsa.register(challenge, rp),
			challenge,
			rp
		);
		expect(credential.algorithm).toBe(-257);
		const login = Passkeys.newChallenge();
		const response = await rsa.signIn(login, rp);
		expect(
			await Passkeys.verifyAuthentication(response, login, rp, { ...credential, signCount: 0 })
		).toBe(0);
	});
});

describe('keys stored before COSE', () => {
	for (const [algorithm, alg] of [
		['ES256', -7],
		['RS256', -257],
	] as const) {
		it(`still verify a ${algorithm} key stored in the old format`, async () => {
			const legacy = await TestAuthenticator.create(algorithm);
			const stored = {
				algorithm: alg,
				id: legacy.id,
				publicKey: await legacy.legacyPublicKey(),
				signCount: 0,
			};
			const challenge = Passkeys.newChallenge();
			const response = await legacy.signIn(challenge, rp);
			expect(await Passkeys.verifyAuthentication(response, challenge, rp, stored)).toBe(0);
			const other = await TestAuthenticator.create(algorithm);
			const forged = await other.signIn(challenge, rp);
			await expect(
				Passkeys.verifyAuthentication(
					{ ...forged, id: legacy.id, rawId: legacy.id },
					challenge,
					rp,
					stored
				)
			).rejects.toThrow(PasskeyError);
		});
	}
});
