import { describe, expect, it } from 'vitest';

import { Format } from './format';

describe('Format.mobile', () => {
	it('shows an E.164 number in international form', () => {
		expect(Format.mobile('+447412345678')).toBe('+44 7412 345678');
	});

	it('returns empty string when it does not parse', () => {
		expect(Format.mobile('nonsense')).toBe('');
	});
});
