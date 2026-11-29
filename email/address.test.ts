import { describe, expect, it } from 'vitest';

import { mailbox } from './address';

const decode = (b64: string) =>
	new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));

describe('mailbox', () => {
	it('returns the bare address without a name', () => {
		expect(mailbox('ada@example.com')).toBe('ada@example.com');
	});

	it('quotes an ASCII name, escaping quotes', () => {
		expect(mailbox('noreply@example.com', 'The "Best" Shop')).toBe(
			'"The \\"Best\\" Shop" <noreply@example.com>'
		);
	});

	it('encodes a non-ASCII name as encoded-words of at most 75 chars', () => {
		const name = 'Zoë '.repeat(20).trim();
		const result = mailbox('noreply@example.com', name);
		expect(result.endsWith(' <noreply@example.com>')).toBe(true);
		const words = [...result.matchAll(/=\?UTF-8\?B\?([^?]+)\?=/g)];
		expect(words.length).toBeGreaterThan(1);
		expect(words.every(([w]) => w.length <= 75)).toBe(true);
		expect(words.map(([, b64]) => decode(b64!)).join('')).toBe(name);
	});

	it('strips line breaks', () => {
		expect(mailbox('a@example.com\r\nBcc: x@example.com')).toBe('a@example.com Bcc: x@example.com');
	});
});
