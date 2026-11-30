import type { AuthSession } from '../types';

const REAUTH_WINDOW_MS = 15 * 60 * 1000;
const RENEW_BELOW_MS = 15 * 24 * 60 * 60 * 1000;

export const SessionPolicy = {
	/** Host-only unless the app sets `cookieDomain`; `secure` always (browsers treat localhost as secure). */
	cookieAttributes: {
		httpOnly: true,
		path: '/',
		sameSite: 'lax',
		secure: true,
	} as const,

	/** A session used with less than `RENEW_BELOW_MS` left is pushed out to a full lifetime again. */
	LIFETIME_MS: 30 * 24 * 60 * 60 * 1000,

	/** How long after signing in, or confirming it's them again, sensitive actions are allowed: a
	 *  stolen session cookie can't quietly plant a lasting credential. */
	REAUTH_WINDOW_MS,

	isFresh(session: Pick<AuthSession, 'reauthenticatedAt'>, now = Date.now()): boolean {
		return now - session.reauthenticatedAt <= REAUTH_WINDOW_MS;
	},

	needsRenewal(expiresAt: number, now: number): boolean {
		return expiresAt - now < RENEW_BELOW_MS;
	},
};
