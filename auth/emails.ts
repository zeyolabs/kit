import type { EmailBrand } from '../utils/email';
import type { AuthCodePurpose } from './schema';

import { renderEmail, renderEmailText } from '../utils/email';

type CodeMessage = {
	code: string;
	email: string;
	expiresInMinutes: number;
	purpose?: AuthCodePurpose;
};

const CODE_COPY = {
	'change-email': {
		action: (to: string) => `Enter this code to make ${to} your sign-in email.`,
		eyebrow: 'New email address',
		heading: (brand: string) => `Confirm your new ${brand} email`,
	},
	reauth: {
		action: (to: string) => `Enter this code to confirm it's you, ${to}.`,
		eyebrow: "Confirm it's you",
		heading: (brand: string) => `Your ${brand} confirmation code`,
	},
	'sign-in': {
		action: (to: string) => `Enter this code to sign in as ${to}.`,
		eyebrow: 'Sign in',
		heading: (brand: string) => `Your ${brand} sign-in code`,
	},
} as const;

/** The code email: a code to type on the page that asked. */
function codeEmail(brand: EmailBrand, message: CodeMessage) {
	const copy = CODE_COPY[message.purpose ?? 'sign-in'];
	const heading = copy.heading(brand.name);
	const params = {
		brand,
		code: message.code,
		eyebrow: copy.eyebrow,
		footnote: `If you didn't ask for this, ignore this email: nobody can use it without the code.`,
		heading,
		intro: [
			copy.action(message.email),
			`It works once and expires in ${message.expiresInMinutes} minutes.`,
		],
		preheader: heading,
		sections: [],
	};
	return {
		html: renderEmail(params),
		subject: heading,
		text: renderEmailText(params),
	};
}

/** An invitation to join an account. */
function inviteEmail(
	brand: EmailBrand,
	invite: { accountName: string; inviter: string; url: string }
) {
	const params = {
		brand,
		cta: { href: invite.url, label: `Join ${invite.accountName}` },
		eyebrow: 'Invitation',
		footnote:
			'The invitation works once and expires in 7 days. Ignore this email if you were not expecting it.',
		heading: `Join ${invite.accountName} on ${brand.name}`,
		intro: [
			`${invite.inviter} invited you to ${invite.accountName}.`,
			'Sign in with this email address to accept.',
		],
		preheader: `${invite.inviter} invited you to ${invite.accountName}`,
		sections: [],
	};
	return {
		html: renderEmail(params),
		subject: `Join ${invite.accountName} on ${brand.name}`,
		text: renderEmailText(params),
	};
}

export const AuthEmails = {
	code: codeEmail,
	invite: inviteEmail,
};
