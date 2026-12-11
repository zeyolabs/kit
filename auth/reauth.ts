import { isHttpError } from '@sveltejs/kit';

/** Message of the 403 an action answers while the session is past its re-verification window. */
export const REAUTH_REQUIRED_MESSAGE = 'Please confirm it’s you to continue.';

export const Reauth = {
	/** `true` for a remote form/query rejection asking the user to confirm it's them. Client-safe. */
	isRequired(error: unknown): boolean {
		return isHttpError(error, 403) && error.body.message === REAUTH_REQUIRED_MESSAGE;
	},
};
