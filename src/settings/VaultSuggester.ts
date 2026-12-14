import { TFile, TFolder, getAllTags, type App } from 'obsidian';
import { safeStr } from '../core/utils';

/** Scans vault metadata cleanly for Settings Note Source auto-suggestions. */
export function getVaultFolders(app: App): string[] {
	const folders: string[] = [];
	for (const f of app.vault.getAllLoadedFiles()) {
		if (f instanceof TFolder && f.path && f.path !== '/') {
			folders.push(f.path);
		}
	}
	return folders.sort((a, b) => a.localeCompare(b));
}

export function getVaultTags(app: App): string[] {
	const tags = new Set<string>();
	for (const file of app.vault.getMarkdownFiles()) {
		const cache = app.metadataCache.getFileCache(file);
		if (!cache) continue;
		for (const tg of getAllTags(cache) ?? []) {
			tags.add(tg);
		}
	}
	return [...tags].sort((a, b) => a.localeCompare(b));
}

export function getVaultPropertyKeys(app: App): string[] {
	const counts = new Map<string, number>();
	for (const file of app.vault.getMarkdownFiles()) {
		const fm = app.metadataCache.getFileCache(file)?.frontmatter;
		if (!fm) continue;
		for (const k of Object.keys(fm)) {
			if (k === 'position') continue;
			counts.set(k, (counts.get(k) ?? 0) + 1);
		}
	}
	return [...counts.entries()]
		.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
		.slice(0, 80)
		.map(([k]) => k);
}

export function getVaultPropertyValues(app: App, propKey: string): string[] {
	if (!propKey) return [];
	const counts = new Map<string, number>();
	for (const file of app.vault.getMarkdownFiles()) {
		const fm = app.metadataCache.getFileCache(file)?.frontmatter;
		if (!fm || !(propKey in fm)) continue;
		const raw: unknown = fm[propKey];
		if (Array.isArray(raw)) {
			for (const item of raw) {
				const s = safeStr(item).trim();
				if (s) counts.set(s, (counts.get(s) ?? 0) + 1);
			}
		} else if (raw !== null && raw !== undefined) {
			const s = safeStr(raw).trim();
			if (s) counts.set(s, (counts.get(s) ?? 0) + 1);
		}
	}
	return [...counts.entries()]
		.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
		.slice(0, 60)
		.map(([v]) => v);
}

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'svg']);

/** Lists image files inside the vault for Avatar / Banner pickers (zero base64 bloat in data.json). */
export function getVaultImages(app: App): string[] {
	const out: string[] = [];
	for (const f of app.vault.getFiles()) {
		if (f instanceof TFile && IMAGE_EXTS.has(f.extension.toLowerCase())) {
			out.push(f.path);
		}
	}
	return out.sort((a, b) => a.localeCompare(b)).slice(0, 120);
}

/** Discovers common Markdown headings across a list of file paths (e.g. "Notes", "Review", "Highlights"). */
export function getCommonHeadings(app: App, filePaths: string[]): string[] {
	const counts = new Map<string, number>();
	const cap = Math.min(filePaths.length, 400);
	for (let i = 0; i < cap; i++) {
		const f = app.vault.getAbstractFileByPath(filePaths[i]);
		if (!(f instanceof TFile)) continue;
		const headings = app.metadataCache.getFileCache(f)?.headings;
		if (!headings) continue;
		const seenInFile = new Set<string>();
		for (const h of headings) {
			const clean = h.heading.trim();
			if (!clean || h.level <= 1 || seenInFile.has(clean)) continue;
			seenInFile.add(clean);
			counts.set(clean, (counts.get(clean) ?? 0) + 1);
		}
	}
	return [...counts.entries()]
		.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
		.slice(0, 24)
		.map(([k]) => k);
}
