import { describe, expect, it } from 'vitest';

import { Normalize } from './normalize';

describe('Normalize.xHandle', () => {
	it('strips protocol + host from a full x.com URL', () => {
		expect(Normalize.xHandle('https://x.com/elonmusk')).toBe('elonmusk');
	});

	it('strips protocol + host from the legacy twitter.com host', () => {
		expect(Normalize.xHandle('https://twitter.com/elonmusk')).toBe('elonmusk');
	});

	it('accepts a host-only string with no protocol', () => {
		expect(Normalize.xHandle('x.com/elonmusk')).toBe('elonmusk');
	});

	it('strips a leading @ from a bare handle', () => {
		expect(Normalize.xHandle('@elonmusk')).toBe('elonmusk');
	});

	it('leaves an already-bare handle as-is', () => {
		expect(Normalize.xHandle('elonmusk')).toBe('elonmusk');
	});

	it('trims surrounding whitespace and slashes', () => {
		expect(Normalize.xHandle('  /elonmusk/  ')).toBe('elonmusk');
	});

	it('returns empty string for nothing usable', () => {
		expect(Normalize.xHandle('')).toBe('');
		expect(Normalize.xHandle('   ')).toBe('');
	});
});

describe('Normalize.mobile', () => {
	it.each([
		['+44 7412 345678', undefined, '+447412345678'],
		['+33 6 12 34 56 78', undefined, '+33612345678'],
		['07412 345678', 'GB', '+447412345678'],
		['6 12 34 56 78', 'FR', '+33612345678'],
	])('reads %s as %s', (raw, country, expected) => {
		expect(Normalize.mobile(raw, country)).toBe(expected);
	});

	it.each([
		['', undefined],
		['abc', 'GB'],
		['07412 345678', undefined],
		['+44 7412 34567845', undefined],
	])('rejects %s', (raw, country) => {
		expect(Normalize.mobile(raw, country)).toBe('');
	});
});

describe('Normalize.mobileInternational', () => {
	it('shows an E.164 number in international form', () => {
		expect(Normalize.mobileInternational('+447412345678')).toBe('+44 7412 345678');
	});

	it('returns empty string when it does not parse', () => {
		expect(Normalize.mobileInternational('nonsense')).toBe('');
	});
});

describe('Normalize.postcode', () => {
	it('keeps the UK format strict, uppercase, without a space', () => {
		expect(Normalize.postcode('GB', 'kt3 6dd')).toBe('KT36DD');
		expect(Normalize.postcode('GB', '12345')).toBe('');
	});

	it('takes any non-empty postcode abroad, tidied', () => {
		expect(Normalize.postcode('FR', ' 75001 ')).toBe('75001');
		expect(Normalize.postcode('NL', '1234  ab')).toBe('1234 AB');
		expect(Normalize.postcode('US', '')).toBe('');
	});
});
