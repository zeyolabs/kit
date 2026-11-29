import type { IStreamClient } from './client';

/** Plays every video from a fixed URL, and records which videos were asked for. */
export class FakeStreamClient implements IStreamClient {
	readonly requested: string[] = [];

	playerUrl(uid: string): Promise<string> {
		this.requested.push(uid);
		return Promise.resolve(`https://stream.test/${uid}/iframe`);
	}
}
