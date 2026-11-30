import { describe, expect, it } from 'vitest';

import { SessionPolicy } from './session-policy';

const NOW = 1_800_000_000_000;

describe('SessionPolicy.needsRenewal', () => {
	it('renews only in the second half of the lifetime', () => {
		const lifetime = SessionPolicy.LIFETIME_MS;
		expect(SessionPolicy.needsRenewal(NOW + lifetime, NOW)).toBe(false);
		expect(SessionPolicy.needsRenewal(NOW + lifetime / 2 + 1, NOW)).toBe(false);
		expect(SessionPolicy.needsRenewal(NOW + lifetime / 2 - 1, NOW)).toBe(true);
	});
});

describe('SessionPolicy.isFresh', () => {
	it('is fresh for the window after the last proof, and not a moment longer', () => {
		const proof = { reauthenticatedAt: NOW };
		expect(SessionPolicy.isFresh(proof, NOW + SessionPolicy.REAUTH_WINDOW_MS)).toBe(true);
		expect(SessionPolicy.isFresh(proof, NOW + SessionPolicy.REAUTH_WINDOW_MS + 1)).toBe(false);
	});

	it('treats a session from before the column existed as not fresh', () => {
		expect(SessionPolicy.isFresh({ reauthenticatedAt: 0 }, NOW)).toBe(false);
	});
});
