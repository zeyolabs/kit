import { error } from '@sveltejs/kit';
import { describe, expect, it } from 'vitest';

import { Reauth, REAUTH_REQUIRED_MESSAGE } from './reauth';

function thrown(status: 401 | 403, message: string): unknown {
	try {
		error(status, message);
	} catch (e) {
		return e;
	}
}

describe('Reauth.isRequired', () => {
	it('is true only for the 403 carrying the re-verify message', () => {
		expect(Reauth.isRequired(thrown(403, REAUTH_REQUIRED_MESSAGE))).toBe(true);
		expect(Reauth.isRequired(thrown(403, 'Forbidden'))).toBe(false);
		expect(Reauth.isRequired(thrown(401, REAUTH_REQUIRED_MESSAGE))).toBe(false);
		expect(Reauth.isRequired(new Error(REAUTH_REQUIRED_MESSAGE))).toBe(false);
		expect(Reauth.isRequired(undefined)).toBe(false);
	});
});
