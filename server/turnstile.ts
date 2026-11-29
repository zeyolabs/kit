import { FormResult } from '../utils/form';

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/** Extra checks on a siteverify answer. Each is off unless given. */
export type TurnstileVerifyOptions = {
	/** The `action` the widget was rendered with. A token minted for another form is rejected. */
	action?: string;
	/** The hostname the token was solved on. A token from another site is rejected. */
	hostname?: string;
	/** The longest token to send. A longer one is false without a request. */
	maxTokenLength?: number;
	/** Aborts siteverify after this many milliseconds, which throws like any failed `fetch`. */
	timeoutMs?: number;
};

/** What a token must have been solved for. Both are required: an unchecked token is replayable. */
export type TurnstileExpectation = {
	/** The `action` the widget was rendered with. A token minted for another form is rejected. */
	action: string;
	/** The hostname the token was solved on. A token from another site is rejected. */
	hostname: string;
};

/** Turnstile tokens are at most 2048 characters; anything longer is junk and never sent on. */
const MAX_TOKEN_LENGTH = 2048;
const TIMEOUT_MS = 5000;

/**
 * Server-side verification of a Cloudflare Turnstile token against the siteverify API. Pure
 * `fetch`, no framework or binding dependency. False unless Cloudflare accepts the token and it
 * was solved for `expect.action` on `expect.hostname`. A siteverify that fails or takes over five
 * seconds throws, so a caller fails closed. Prefer `Turnstile.verify` / `Turnstile.gate`.
 */
export async function verifyTurnstile(
	token: string,
	ip: null | string | undefined,
	secretKey: string,
	expect: TurnstileExpectation
): Promise<boolean> {
	if (!token || token.length > MAX_TOKEN_LENGTH) return false;
	const params = new URLSearchParams({ response: token, secret: secretKey });
	if (ip) params.set('remoteip', ip);
	const response = await fetch(SITEVERIFY_URL, {
		body: params,
		method: 'POST',
		signal: AbortSignal.timeout(TIMEOUT_MS),
	});
	const result = (await response.json()) as {
		action?: string;
		hostname?: string;
		success?: boolean;
	};
	return (
		result.success === true &&
		result.action === expect.action &&
		result.hostname === expect.hostname
	);
}

/** Where a gate gets the request's secret key and client address. The app supplies both. */
export type TurnstileGateOptions = {
	/** The `action` the form's widget is rendered with. */
	action: string;
	/** The site's hostname for this request (`getRequestEvent().url.hostname`). */
	hostname: () => string;
	/** Client address per call (SvelteKit's `getRequestEvent().getClientAddress()`); may be null. */
	ip?: () => null | string | undefined;
	/** The error shown when the check fails. */
	message?: string;
	/** The secret key: a string, or a function called per check (a Secrets Store binding, a loopback test key). */
	secret: (() => Promise<string> | string) | string;
};

/**
 * Turnstile helpers: a library (an object of static functions, no state, no bindings), like
 * `Schema` and `FormResult`.
 */
export const Turnstile = {
	/**
	 * Gates a form handler behind Turnstile. The validated input carries `turnstileToken`; the gate
	 * verifies it and strips it before calling the handler. A missing or rejected token returns
	 * `FormResult.err(message)` and the handler never runs; a throwing `secret` or `fetch` also
	 * stops the handler (fails closed).
	 */
	gate({
		action,
		hostname,
		ip = () => null,
		message = 'Bot check failed. Please try again.',
		secret,
	}: TurnstileGateOptions) {
		return function gated<TData extends { turnstileToken: string }, TResult>(
			handler: (data: Omit<TData, 'turnstileToken'>) => Promise<FormResult<TResult | void>>
		): (data: TData) => Promise<FormResult<TResult | void>> {
			return async ({ turnstileToken, ...data }: TData) => {
				if (
					!(await Turnstile.verify(turnstileToken, ip(), secret, { action, hostname: hostname() }))
				) {
					return FormResult.err(message);
				}
				return handler(data as Omit<TData, 'turnstileToken'>);
			};
		};
	},

	/**
	 * True only when siteverify accepts the token and it was solved for `expect`. An empty token is
	 * false without a request, and `secret` is only resolved when there is a token to check.
	 */
	async verify(
		token: string,
		ip: null | string | undefined,
		secret: (() => Promise<string> | string) | string,
		expect: TurnstileExpectation
	): Promise<boolean> {
		if (!token) return false;
		const key = typeof secret === 'function' ? await secret() : secret;
		return verifyTurnstile(token, ip, key, expect);
	},
};
