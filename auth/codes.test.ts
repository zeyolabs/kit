import { describe, expect, it } from 'vitest';

import { Codes } from './codes';

describe('Codes', () => {
	it('generates six characters without look-alikes', () => {
		for (let i = 0; i < 200; i++) expect(Codes.generate()).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
	});

	it('ignores case, spaces and dashes when typing', () => {
		expect(Codes.normalise(' ab-c d2 ')).toBe('ABCD2');
		expect(Codes.normalise(null)).toBe('');
	});

	it('digests under the key, the id and the code', async () => {
		const base = await Codes.digest('key', 'id', 'ABCDEF');
		expect(base).toMatch(/^[0-9a-f]{64}$/);
		expect(await Codes.digest('other', 'id', 'ABCDEF')).not.toBe(base);
		expect(await Codes.digest('key', 'other', 'ABCDEF')).not.toBe(base);
		expect(await Codes.digest('key', 'id', 'ABCDEG')).not.toBe(base);
	});
});
