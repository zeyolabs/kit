export const Tokens = {
	/** Splits an `<id>.<secret>` cookie value; `null` unless it is exactly two non-empty parts. */
	split(token: string): null | { id: string; secret: string } {
		const parts = token.split('.');
		if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
		return { id: parts[0], secret: parts[1] };
	},
};
