import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { isRetryableEntry, SES_BULK_LIMIT, SESMailClient, SesRetryableError } from './ses';

const log = { error: vi.fn(async () => undefined) };
const client = () =>
	new SESMailClient(
		{ accessKeyId: 'AKIDEXAMPLE', region: 'eu-west-2', secretAccessKey: 'secret' },
		{ logger: log as never }
	);

let fetchMock: ReturnType<typeof vi.fn>;

function respond(status: number, body: unknown) {
	fetchMock.mockResolvedValueOnce(
		new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })
	);
}

type SesBody = {
	BulkEmailEntries?: unknown;
	Content?: { Simple: Record<string, unknown> };
	DefaultContent?: { Template: { Attachments?: unknown; TemplateContent: unknown } };
	Destination?: unknown;
	FromEmailAddress?: string;
	ReplyToAddresses?: string[];
};

/** The request SES received: URL, headers and parsed JSON body. */
function sent(call = 0) {
	const request = fetchMock.mock.calls[call]![0] as Request;
	return {
		body: request.clone().json() as Promise<SesBody>,
		headers: request.headers,
		url: request.url,
	};
}

beforeEach(() => {
	fetchMock = vi.fn();
	vi.stubGlobal('fetch', fetchMock);
	log.error.mockClear();
});

afterEach(() => vi.unstubAllGlobals());

describe('SESMailClient.send', () => {
	it('posts the message fields to SendEmail, signed for the region', async () => {
		respond(200, { MessageId: 'm1' });
		await expect(
			client().send({
				attachments: [{ base64Data: btoa('note'), contentType: 'text/plain', filename: 'a.txt' }],
				from: 'noreply@example.com',
				fromName: 'Exämple website',
				html: '<p>Hi</p>',
				replyTo: { email: 'ada@example.com' },
				subject: 'Hello',
				text: 'Hi',
				to: 'bob@example.com',
			})
		).resolves.toBe(true);
		const { body, headers, url } = sent();
		expect(url).toBe('https://email.eu-west-2.amazonaws.com/v2/email/outbound-emails');
		expect(headers.get('authorization')).toMatch(
			/^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\/\d{8}\/eu-west-2\/ses\/aws4_request/
		);
		expect(await body).toEqual({
			Content: {
				Simple: {
					Attachments: [
						{
							ContentTransferEncoding: 'BASE64',
							ContentType: 'text/plain',
							FileName: 'a.txt',
							RawContent: btoa('note'),
						},
					],
					Body: {
						Html: { Charset: 'UTF-8', Data: '<p>Hi</p>' },
						Text: { Charset: 'UTF-8', Data: 'Hi' },
					},
					Subject: { Charset: 'UTF-8', Data: 'Hello' },
				},
			},
			Destination: { ToAddresses: ['bob@example.com'] },
			FromEmailAddress: expect.stringMatching(/^=\?UTF-8\?.+\?= <noreply@example\.com>$/),
			ReplyToAddresses: ['ada@example.com'],
		});
	});

	it('logs and returns false on failure; deliver throws', async () => {
		respond(400, { message: 'Email address is not verified.' });
		await expect(
			client().send({ from: 'a@example.com', subject: 's', text: 't', to: 'x@example.com' })
		).resolves.toBe(false);
		expect(log.error).toHaveBeenCalledOnce();
		respond(400, { message: 'Email address is not verified.' });
		await expect(
			client().deliver({ from: 'a@example.com', subject: 's', text: 't', to: 'x@example.com' })
		).rejects.toThrow('Email address is not verified.');
	});
});

describe('SESMailClient.sendBulk', () => {
	const message = {
		attachments: [{ base64Data: btoa('note'), contentType: 'text/plain', filename: 'note.txt' }],
		from: 'noreply@example.com',
		fromName: 'Example',
		html: '<p>News</p>',
		recipients: ['a@example.com', 'b@example.com'],
		subject: 'News',
		text: 'News',
	};

	it('sends one entry per recipient and returns their results in order', async () => {
		respond(200, {
			BulkEmailEntryResults: [
				{ Status: 'SUCCESS' },
				{ Error: 'Address blacklisted.', Status: 'MESSAGE_REJECTED' },
			],
		});
		await expect(client().sendBulk(message)).resolves.toEqual([
			{ error: undefined, status: 'SUCCESS' },
			{ error: 'Address blacklisted.', status: 'MESSAGE_REJECTED' },
		]);
		const { body, url } = sent();
		expect(url).toBe('https://email.eu-west-2.amazonaws.com/v2/email/outbound-bulk-emails');
		const payload = await body;
		expect(payload.BulkEmailEntries).toEqual([
			{ Destination: { ToAddresses: ['a@example.com'] } },
			{ Destination: { ToAddresses: ['b@example.com'] } },
		]);
		expect(payload.FromEmailAddress).toBe('"Example" <noreply@example.com>');
		expect(payload.DefaultContent!.Template.TemplateContent).toEqual({
			Html: '<p>News</p>',
			Subject: 'News',
			Text: 'News',
		});
		expect(payload.DefaultContent!.Template.Attachments).toEqual([
			{
				ContentTransferEncoding: 'BASE64',
				ContentType: 'text/plain',
				FileName: 'note.txt',
				RawContent: btoa('note'),
			},
		]);
	});

	it('refuses more than the SES limit and sends nothing for no recipients', async () => {
		const recipients = Array.from({ length: SES_BULK_LIMIT + 1 }, (_, i) => `u${i}@example.com`);
		await expect(client().sendBulk({ ...message, recipients })).rejects.toThrow('at most 50');
		await expect(client().sendBulk({ ...message, recipients: [] })).resolves.toEqual([]);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('marks throttling and server errors retryable, a rejection not', async () => {
		respond(429, { message: 'Maximum sending rate exceeded.' });
		await expect(client().sendBulk(message)).rejects.toBeInstanceOf(SesRetryableError);
		respond(503, '<html>Service Unavailable</html>');
		await expect(client().sendBulk(message)).rejects.toBeInstanceOf(SesRetryableError);
		respond(400, { message: 'Template content is invalid.' });
		const rejected = client().sendBulk(message);
		await expect(rejected).rejects.toThrow('Template content is invalid.');
		await expect(rejected).rejects.not.toBeInstanceOf(SesRetryableError);
	});
});

describe('isRetryableEntry', () => {
	it('is true only for the statuses SES documents as transient', () => {
		expect(isRetryableEntry({ status: 'ACCOUNT_THROTTLED' })).toBe(true);
		expect(isRetryableEntry({ status: 'TRANSIENT_FAILURE' })).toBe(true);
		expect(isRetryableEntry({ status: 'SUCCESS' })).toBe(false);
		expect(isRetryableEntry({ error: 'bad address', status: 'MESSAGE_REJECTED' })).toBe(false);
	});
});
