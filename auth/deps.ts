import type { ResolvedAuthConfig } from './config';
import type { SignInDeps } from './sign-in-manager';

import { Auth } from './config';

export const AuthDeps = {
	/** What `SignInManager` needs, from the app's `Auth.configure`. */
	fromConfig(config: ResolvedAuthConfig = Auth.config()): SignInDeps {
		return {
			brand: config.emailBrand,
			codeSecret: config.codeSecret,
			db: config.db(),
			from: config.emailFrom,
			isAllowed: config.isAllowed,
			mail: config.email,
			onSignIn: config.onSignIn,
			turnstile: () => config.turnstile?.() ?? null,
		};
	},
};
