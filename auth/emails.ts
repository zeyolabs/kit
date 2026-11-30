import type { EmailBrand } from '../utils/email';

import { renderEmail, renderEmailText } from '../utils/email';

type CodeMessage = { code: string; email: string; expiresInMinutes: number };

/** The sign-in email: a code to type on the page that asked. */
function codeEmail(brand: EmailBrand, message: CodeMessage) {
	const params = {
		brand,
		code: message.code,
		eyebrow: 'Sign in',
		footnote: `If you didn't ask to sign in, ignore this email: nobody can sign in without this code.`,
		heading: `Your ${brand.name} sign-in code`,
		intro: [
			`Enter this code to sign in as ${message.email}.`,
			`It works once and expires in ${message.expiresInMinutes} minutes.`,
		],
		preheader: `Your sign-in code for ${brand.name}`,
		sections: [],
	};
	return {
		html: renderEmail(params),
		subject: `Your ${brand.name} sign-in code`,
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
