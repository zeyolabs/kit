import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { Schema } from './schema';

describe('Schema.Email', () => {
	it('trims and lowercases', () => {
		expect(Schema.Email.parse('  Mark@Example.COM  ')).toBe('mark@example.com');
	});

	it('rejects an invalid format even after trimming', () => {
		expect(Schema.Email.safeParse('  not-an-email  ').success).toBe(false);
	});
});

describe('Schema.PhoneNumber', () => {
	it('stores a valid number as E.164', () => {
		expect(Schema.PhoneNumber.parse('+44 7412 345678')).toBe('+447412345678');
	});

	it.each(['', '07412 345678', '+999 1234'])('rejects %s', (value) => {
		expect(Schema.PhoneNumber.safeParse(value).success).toBe(false);
	});
});

describe('Schema.postcodeCheck', () => {
	const address = z
		.object({ country: z.string(), postcode: z.string() })
		.check(Schema.postcodeCheck('postcode', (value) => value));

	it('applies the UK rule only to GB', () => {
		expect(address.safeParse({ country: 'GB', postcode: 'KT3 6DD' }).success).toBe(true);
		expect(address.safeParse({ country: 'GB', postcode: '75001' }).success).toBe(false);
		expect(address.safeParse({ country: 'FR', postcode: '75001' }).success).toBe(true);
	});

	it('reports the issue on the postcode field', () => {
		const result = address.safeParse({ country: 'FR', postcode: '' });
		expect(result.error?.issues[0]?.path).toEqual(['postcode']);
	});
});
