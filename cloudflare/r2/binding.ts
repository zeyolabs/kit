export type R2PutItem = {
	body: ArrayBuffer | ReadableStream | string;
	contentType?: string;
	key: string;
};

export interface IR2BindingClient {
	delete(keys: string | string[]): Promise<void>;
	get(key: string): Promise<ArrayBuffer | null>;
	getBase64(key: string): Promise<null | string>;
	put(key: string, body: R2PutItem['body'], contentType?: string): Promise<void>;
	putAll(items: R2PutItem[]): Promise<void>;
}

/** Worker-side R2 over a bucket binding. For browser uploads and downloads (presigned URLs over
 *  the S3 API) use `R2Client`. */
export class R2BindingClient implements IR2BindingClient {
	constructor(private readonly bucket: R2Bucket) {}

	async delete(keys: string | string[]): Promise<void> {
		await this.bucket.delete(keys);
	}

	async get(key: string): Promise<ArrayBuffer | null> {
		const object = await this.bucket.get(key);
		return object ? object.arrayBuffer() : null;
	}

	async getBase64(key: string): Promise<null | string> {
		const body = await this.get(key);
		return body && Buffer.from(body).toString('base64');
	}

	async put(key: string, body: R2PutItem['body'], contentType?: string): Promise<void> {
		await this.bucket.put(key, body, contentType ? { httpMetadata: { contentType } } : undefined);
	}

	/** All or nothing: if any upload fails, the ones that landed are deleted and the error rethrown. */
	async putAll(items: R2PutItem[]): Promise<void> {
		// Settled, so the cleanup never races an upload still in flight.
		const results = await Promise.allSettled(
			items.map(({ body, contentType, key }) => this.put(key, body, contentType))
		);
		const failure = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
		if (!failure) return;
		const landed = items.filter((_, i) => results[i].status === 'fulfilled').map((i) => i.key);
		if (landed.length) await this.delete(landed).catch(() => {});
		throw failure.reason;
	}
}
