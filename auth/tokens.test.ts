import { describe, expect, it } from 'vitest';

import { Tokens } from './tokens';

describe('Tokens.split', () => {
	it('splits id.secret and rejects anything else', () => {
		expect(Tokens.split('a.b')).toEqual({ id: 'a', secret: 'b' });
		expect(Tokens.split('a')).toBeNull();
		expect(Tokens.split('a.b.c')).toBeNull();
		expect(Tokens.split('.b')).toBeNull();
	});
});
