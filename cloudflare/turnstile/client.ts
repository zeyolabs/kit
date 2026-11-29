import { type TurnstileExpectation, verifyTurnstile } from '../../server/turnstile';

export type TurnstileCheck = TurnstileExpectation & { ip: null | string; token: string };

export interface ITurnstileClient {
	/** The widget's public site key. */
	siteKey(): string;
	/** True only when the token verifies for this action and hostname. An empty token is false without a request. */
	verify(check: TurnstileCheck): Promise<boolean>;
}

/** Cloudflare's Turnstile siteverify API. */
export class TurnstileClient implements ITurnstileClient {
	constructor(private readonly keys: { secret: string; siteKey: string }) {}

	siteKey(): string {
		return this.keys.siteKey;
	}

	async verify({ action, hostname, ip, token }: TurnstileCheck): Promise<boolean> {
		if (!token) return false;
		return verifyTurnstile(token, ip, this.keys.secret, { action, hostname });
	}
}

/** Cloudflare's test site key: the widget always passes, so local dev needs no real widget. */
const TEST_SITE_KEY = '1x00000000000000000000AA';

/** For local dev: renders Cloudflare's always-pass test widget and accepts any non-empty token. */
export class DevTurnstileClient implements ITurnstileClient {
	siteKey(): string {
		return TEST_SITE_KEY;
	}

	verify({ token }: TurnstileCheck): Promise<boolean> {
		return Promise.resolve(Boolean(token));
	}
}
