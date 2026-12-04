import { Crypto } from '../../utils/crypto';
import { Codes } from '../codes';
import { Tokens } from '../tokens';
import { type CodeBinding, type CodeVerdict, emailCodeConformance } from './email-codes';

type Row = {
	attempts: number;
	binding: CodeBinding;
	codeHash: string;
	email: string;
	expiresAt: number;
	id: string;
	secretHash: string;
};

const users = [
	{ email: 'ada@example.com', id: 1 },
	{ email: 'bob@example.com', id: 2 },
];
let rows = new Map<string, Row>();

async function issue(email: string, binding: CodeBinding = {}) {
	const purpose = binding.purpose ?? 'sign-in';
	const live = [...rows.values()].filter(
		(row) =>
			row.email === email &&
			(row.binding.purpose ?? 'sign-in') === purpose &&
			row.expiresAt > Date.now()
	);
	if (live.length >= Codes.MAX_LIVE) return null;
	const id = Crypto.getRandomSecret(12);
	const secret = Crypto.getRandomSecret(32);
	const code = Codes.generate();
	rows.set(id, {
		attempts: 0,
		binding,
		codeHash: await Codes.digest('test-secret', id, code),
		email,
		expiresAt: Date.now() + Codes.TTL_MS,
		id,
		secretHash: await Crypto.hashSecret(secret),
	});
	return { code, cookie: `${id}.${secret}` };
}

// No await between the attempt check and the increment, so parallel guesses cannot pass the cap.
async function verify(
	cookie: string | undefined,
	input: string,
	binding: CodeBinding = {}
): Promise<CodeVerdict> {
	const split = cookie ? Tokens.split(cookie) : null;
	if (!split) return { error: 'code_expired', ok: false };
	const row = rows.get(split.id);
	if (!row || !(await Crypto.verifySecret(split.secret, row.secretHash))) {
		return { error: 'code_invalid', ok: false };
	}
	const purpose = binding.purpose ?? 'sign-in';
	const bound = 'userId' in binding ? binding.userId : null;
	const rowBound = 'userId' in row.binding ? row.binding.userId : null;
	if ((row.binding.purpose ?? 'sign-in') !== purpose || bound !== rowBound) {
		return { error: 'code_invalid', ok: false };
	}
	if (row.expiresAt <= Date.now()) {
		rows.delete(row.id);
		return { error: 'code_expired', ok: false };
	}
	if (row.attempts >= Codes.ATTEMPTS) {
		rows.delete(row.id);
		return { error: 'code_locked', ok: false };
	}
	row.attempts += 1;
	const digest = await Codes.digest('test-secret', row.id, Codes.normalise(input));
	if (!Crypto.timingSafeEquals(digest, row.codeHash)) return { error: 'code_invalid', ok: false };
	if (!rows.delete(row.id)) return { error: 'code_invalid', ok: false };
	return {
		email: row.email,
		newEmail: 'newEmail' in row.binding ? (row.binding.newEmail ?? null) : null,
		ok: true,
	};
}

emailCodeConformance('reference', {
	attempts: Codes.ATTEMPTS,
	issue,
	maxLive: Codes.MAX_LIVE,
	async reset() {
		rows = new Map();
		return { other: users[1], user: users[0] };
	},
	async stored() {
		return JSON.stringify([...rows.values()]);
	},
	ttlMs: Codes.TTL_MS,
	verify,
});
