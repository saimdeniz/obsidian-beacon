import { builtinModules } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { viteStaticCopy } from 'vite-plugin-static-copy';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(({ mode }) => {
	const prod = mode === 'production';
	const isTest = mode === 'test';

	return {
		plugins: [
			viteStaticCopy({
				targets: [
					{ src: 'manifest.json', dest: '.' },
				],
			}),
		],
		resolve: {
			alias: {
				src: path.resolve(__dirname, './src'),
				...(isTest ? { obsidian: path.resolve(__dirname, './tests/__mocks__/obsidian.ts') } : {}),
			},
		},
		build: {
			outDir: 'dist',
			emptyOutDir: true,
			minify: prod,
			sourcemap: prod ? false : 'inline',
			cssCodeSplit: false,
			lib: {
				entry: path.resolve(__dirname, 'src/main.ts'),
				name: 'main',
				fileName: () => 'main.js',
				formats: ['cjs'],
			},
			rollupOptions: {
				output: {
					entryFileNames: 'main.js',
					assetFileNames: (assetInfo) => {
						if (assetInfo.name && assetInfo.name.endsWith('.css')) {
							return 'styles.css';
						}
						return '[name][extname]';
					},
				},
				external: [
					'obsidian',
					'electron',
					'@codemirror/state',
					'@codemirror/view',
					'@lezer/common',
					'@lezer/highlight',
					'@lezer/lr',
					...builtinModules,
				],
			},
		},
	};
});
