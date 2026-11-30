import type { LoginError } from './login';

export type AuthSession = {
	createdAt: number;
	expiresAt: number;
	id: string;
	reauthenticatedAt: number;
};

export type AuthUser = { avatarUrl: null | string; email: string; id: number; name: string };

/** A live session as listed for its owner. */
export type SessionInfo = {
	createdAt: number;
	expiresAt: number;
	id: string;
	ipAddress: null | string;
	lastUsedAt: number;
	userAgent: null | string;
};

export type SessionMeta = { ipAddress?: null | string; userAgent?: null | string };

/** What a code is for: signing in, or (for someone already signed in) confirming it's them or
 *  moving to a new address. The last two are bound to the user, so a code can't be used by another. */
export type CodeBinding =
	| { newEmail?: string; purpose: 'change-email'; userId: number }
	| { purpose: 'reauth'; userId: number }
	| { purpose?: 'sign-in' };

export type CodeFailure = Extract<LoginError, 'code_expired' | 'code_invalid' | 'code_locked'>;
