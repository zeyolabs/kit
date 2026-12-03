import { afterEach, describe, expect, it, vi } from 'vitest';

import { AppVite } from './app-config.js';

describe('AppVite.config', () => {
	it('builds the shared config with only the given differences', () => {
		const config = AppVite.config({
			packages: ['kit', 'shopping', 'ui'],
			port: 5174,
			sentryOrg: 'org',
			sentryProject: 'shop',
		});
		expect(config.server).toEqual({ port: 5174, strictPort: true });
		expect(config.cacheDir).toBe('.cache/.vite');
		expect(config.optimizeDeps?.exclude).toEqual([
			'@zeyolabs/kit',
			'@zeyolabs/shopping',
			'@zeyolabs/ui',
		]);
		expect(config.test).toEqual({ include: ['src/**/*.test.ts'] });
		expect(config.resolve?.dedupe).toEqual(['@sveltejs/kit']);
		expect((config.plugins ?? []).length).toBeGreaterThan(3);
	});

	it('merges Turnstile and extra CSP sources into the shared base', () => {
		const csp = AppVite.csp({
			csp: { 'img-src': ['https://images.example.com'] },
			turnstile: true,
		});
		expect(csp['img-src']).toEqual(['self', 'data:', 'https://images.example.com']);
		expect(csp['script-src']).toEqual(['self', 'https://challenges.cloudflare.com']);
		expect(csp['frame-src']).toEqual(['https://challenges.cloudflare.com']);
		expect(AppVite.csp({})['frame-src']).toBeUndefined();
	});

	it('runs app plugins before SvelteKit', async () => {
		const config = AppVite.config({
			kit: { files: { assets: '../web/static' } },
			plugins: [{ name: 'app-plugin' }],
			port: 5174,
			sentryOrg: 'org',
			sentryProject: 'app',
		});
		const flatten = async (items: unknown[]): Promise<{ name?: string }[]> =>
			(
				await Promise.all(
					items.map(async (item) => {
						const value = await item;
						return Array.isArray(value) ? flatten(value) : [value as { name?: string }];
					})
				)
			).flat();
		const names = (await flatten(config.plugins ?? [])).map((plugin) => plugin?.name);
		expect(names.indexOf('app-plugin')).toBeGreaterThan(-1);
		expect(names.indexOf('app-plugin')).toBeLessThan(names.indexOf('vite-plugin-svelte'));
	});

	it('leaves out the test block when asked', () => {
		expect(
			AppVite.config({ port: 5190, sentryOrg: 'org', sentryProject: 'app', test: false }).test
		).toBeUndefined();
	});

	describe('wrangler env', () => {
		const runConfigHook = (command: 'build' | 'serve') => {
			const plugins = AppVite.config({ port: 5190, sentryOrg: 'org', sentryProject: 'app' })
				.plugins as { config?: (c: object, e: { command: string }) => void; name?: string }[];
			const plugin = plugins.find((p) => p?.name === 'zeyolabs:cloudflare-env');
			plugin?.config?.({}, { command });
			return process.env.CLOUDFLARE_ENV;
		};

		afterEach(() => vi.unstubAllEnvs());

		it('uses dev for the dev server and prod for builds', () => {
			vi.stubEnv('VITEST', '');
			vi.stubEnv('CLOUDFLARE_ENV', undefined);
			expect(runConfigHook('serve')).toBe('dev');
			vi.stubEnv('CLOUDFLARE_ENV', undefined);
			expect(runConfigHook('build')).toBe('prod');
		});

		it('uses prod under Vitest', () => {
			vi.stubEnv('CLOUDFLARE_ENV', undefined);
			expect(runConfigHook('serve')).toBe('prod');
		});

		it('keeps an explicit CLOUDFLARE_ENV', () => {
			vi.stubEnv('CLOUDFLARE_ENV', 'staging');
			expect(runConfigHook('build')).toBe('staging');
		});
	});
});
