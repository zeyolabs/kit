const encoder = new TextEncoder();
// An RFC 2047 encoded-word is at most 75 chars; `=?UTF-8?B?` + `?=` leaves 63 base64 chars, 45 bytes.
const ENCODED_WORD_BYTES = 45;

const word = (bytes: number[]) => `=?UTF-8?B?${btoa(String.fromCharCode(...bytes))}?=`;

function encodedWords(value: string): string {
	const words: string[] = [];
	let chunk: number[] = [];
	for (const char of value) {
		const bytes = encoder.encode(char);
		if (chunk.length + bytes.length > ENCODED_WORD_BYTES) {
			words.push(word(chunk));
			chunk = [];
		}
		chunk.push(...bytes);
	}
	if (chunk.length) words.push(word(chunk));
	return words.join(' ');
}

// A CR or LF would start a new header: header injection.
const singleLine = (value: string) => value.replace(/[\r\n]+/g, ' ');

/** `"Name" <email>`, with a non-ASCII name as RFC 2047 encoded-words (SES requires it). */
export function mailbox(email: string, name?: string): string {
	const address = singleLine(email);
	if (!name) return address;
	const display = singleLine(name);
	return /^[\x20-\x7e]*$/.test(display)
		? `"${display.replace(/["\\]/g, '\\$&')}" <${address}>`
		: `${encodedWords(display)} <${address}>`;
}
