import { beforeEach, describe, expect, it } from 'vitest';

import { createTestDb } from './__fixtures__/db';
import { UserService } from './users';

let users: UserService;

beforeEach(async () => {
	users = new UserService(await createTestDb());
});

describe('UserService', () => {
	it('creates a user once per email, case-insensitively, named after the address', async () => {
		const first = await users.findOrCreate('Ada@Example.com');
		const again = await users.findOrCreate('ada@example.com ');
		expect(again.id).toBe(first.id);
		expect(first).toMatchObject({ email: 'ada@example.com', name: 'ada' });
	});

	it('finds a user by id', async () => {
		const { id } = await users.findOrCreate('ada@example.com');
		expect(await users.find(id)).toMatchObject({ email: 'ada@example.com', id });
	});
});
