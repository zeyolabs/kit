import { AwsClient } from 'aws4fetch';

import { mailbox } from './address';
import { BaseMailClient, type EmailAttachment, type MailClientOptions, type Message } from './base';

// Email through the Amazon SES v2 HTTP API (SigV4-signed fetch), so it runs on any Worker:
// `SendEmail` for one recipient, `SendBulkEmail` for up to 50, each sent their own copy. SES builds
// the MIME from the fields, so the IAM key needs only `ses:SendEmail` and `ses:SendBulkEmail`. Same `IMailClient` contract, so `DevMailClient` and `FakeMailClient`
// stand in for it too.

/** SES takes at most 50 entries per `SendBulkEmail` call. */
export const SES_BULK_LIMIT = 50;

/** One message to many recipients; each gets their own copy and never sees the others. */
export type BulkMessage = Omit<Message, 'to'> & { recipients: string[] };

/** Per-recipient outcome of `sendBulk`, in the order of `recipients`. */
export type BulkResult = { error?: string; status: string };

/** Throttled or a server error: worth retrying later, unlike a rejected message. */
export class SesRetryableError extends Error {
	override name = 'SesRetryableError';
}

const RETRYABLE_MESSAGE = /throttl|rate exceeded|maximum sending rate/i;

// Per-entry statuses SES documents as transient.
const RETRYABLE_ENTRY_STATUSES = new Set(['ACCOUNT_THROTTLED', 'TRANSIENT_FAILURE']);

/** A `sendBulk` entry worth sending again later. */
export const isRetryableEntry = (result: BulkResult) => RETRYABLE_ENTRY_STATUSES.has(result.status);

/** An IAM key allowed `ses:SendEmail` and `ses:SendBulkEmail`. */
export type SesCredentials = { accessKeyId: string; region: string; secretAccessKey: string };

export class SESMailClient extends BaseMailClient {
	constructor(
		private readonly credentials: SesCredentials,
		options?: MailClientOptions
	) {
		super(options);
	}

	async deliver(input: Message): Promise<void> {
		await this.request('outbound-emails', {
			Content: {
				Simple: {
					...(input.attachments?.length && { Attachments: input.attachments.map(attachment) }),
					Body: {
						...(input.html !== undefined && { Html: utf8(input.html) }),
						...(input.text !== undefined && { Text: utf8(input.text) }),
					},
					Subject: utf8(input.subject),
				},
			},
			Destination: { ToAddresses: [input.to] },
			...sender(input),
		});
	}

	/** Sends `input` to every recipient (at most `SES_BULK_LIMIT`), one copy each. */
	async sendBulk(input: BulkMessage): Promise<BulkResult[]> {
		if (input.recipients.length === 0) return [];
		if (input.recipients.length > SES_BULK_LIMIT) {
			throw new Error(`SESMailClient.sendBulk: at most ${SES_BULK_LIMIT} recipients`);
		}
		const json = (await this.request('outbound-bulk-emails', {
			BulkEmailEntries: input.recipients.map((to) => ({ Destination: { ToAddresses: [to] } })),
			DefaultContent: {
				Template: {
					...(input.attachments?.length && { Attachments: input.attachments.map(attachment) }),
					TemplateContent: { Html: input.html, Subject: input.subject, Text: input.text },
					TemplateData: '{}',
				},
			},
			...sender(input),
		})) as { BulkEmailEntryResults?: { Error?: string; Status: string }[] };
		if (!json.BulkEmailEntryResults) throw new Error('SESMailClient.sendBulk: no results');
		// SES returns the results in the order of the entries.
		return json.BulkEmailEntryResults.map((r) => ({ error: r.Error, status: r.Status }));
	}

	private async request(path: string, payload: unknown): Promise<unknown> {
		const { accessKeyId, region, secretAccessKey } = this.credentials;
		const aws = new AwsClient({
			accessKeyId,
			region,
			// The caller decides when to retry (SesRetryableError); aws4fetch's own backoff would
			// hold a Worker request for seconds.
			retries: 0,
			secretAccessKey,
			service: 'ses',
		});
		const response = await aws.fetch(`https://email.${region}.amazonaws.com/v2/email/${path}`, {
			body: JSON.stringify(payload),
			headers: { 'Content-Type': 'application/json' },
			method: 'POST',
		});
		const text = await response.text();
		let json: Record<string, unknown> & { message?: string } = {};
		try {
			json = JSON.parse(text);
		} catch {
			// Not JSON: an HTML error page from a proxy, say; reported below by status.
		}
		if (response.ok) return json;
		const reason = json.message ?? `${response.status} ${text.slice(0, 200)}`;
		const retryable =
			response.status === 429 || response.status >= 500 || RETRYABLE_MESSAGE.test(reason);
		const message = `SES ${path}: ${reason}`;
		throw retryable ? new SesRetryableError(message) : new Error(message);
	}
}

const utf8 = (data: string) => ({ Charset: 'UTF-8', Data: data });

function sender(input: Omit<Message, 'to'>) {
	return {
		FromEmailAddress: mailbox(input.from, input.fromName),
		...(input.replyTo && {
			ReplyToAddresses: [mailbox(input.replyTo.email, input.replyTo.name)],
		}),
	};
}

function attachment({ base64Data, contentType, filename }: EmailAttachment) {
	return {
		ContentTransferEncoding: 'BASE64',
		ContentType: contentType,
		FileName: filename,
		RawContent: base64Data,
	};
}
