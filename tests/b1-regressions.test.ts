import { describe, expect, it, vi } from 'vitest';

// Mock UI primitives so Vitest never traverses `src/ui/primitives/Icon.ts` -> `obsidian` (types-only package)
vi.mock('../src/ui/primitives', () => ({
	closePopoverForHost: () => false,
	createAnchoredPopover: () => ({ el: {}, close: () => {} }),
	createEditorialSegmented: () => {},
	createEditorialSlider: () => {},
	createIcon: () => {},
}));

import { extractDate, formatDateUTC, toFiniteNumber } from '../src/core/DateUtils';
import { FormulaEngine } from '../src/core/FormulaEngine';
import { sanitizeImportedSettings } from '../src/settings/backupUtils';
import { resolveUniversalShelf } from '../src/views/home/HomeHelpers';
import { buildDiaryEventStream, parseDiaryRecords } from '../src/views/diary/DiaryIndex';
import { isExternalLinkValue } from '../src/ui/InspectorLinksBar';
import { DEFAULT_BACKGROUND, DEFAULT_SETTINGS, type HomeBlockConfig, type PropertyDescriptor, type SpaceConfig, type VaultRecord } from '../src/types';

function makeRecord(id: string, fields: Record<string, unknown>, mtime = '2026-04-01'): VaultRecord {
	return {
		filePath: `Library/${id}.md`,
		basename: id,
		title: id,
		fields,
		fileFields: { 'file.name': id, 'file.folder': 'Library', 'file.mtime': mtime },
	};
}

function makeSpace(overrides: Partial<SpaceConfig> = {}): SpaceConfig {
	return {
		id: 'sp-test',
		name: 'Test Space',
		source: { mode: 'folder', value: 'Library' },
		roles: {},
		features: {
			calendarEnabled: true,
			diaryEnabled: true,
			diaryStartDate: 'startDate',
			diaryEndDate: 'endDate',
			diaryRatingField: 'rating',
			diaryRatingScale: 10,
		},
		globalFilters: { logic: 'and', rules: [] },
		formulas: {},
		indexStrip: [],
		widgets: [],
		baseViews: [],
		...overrides,
	};
}

describe('B1 Regression: DateUtils (extractDate calendar validation & toFiniteNumber)', () => {
	it('returns null for impossible rollover dates across ISO, EU, and natural formats', () => {
		expect(extractDate('2026-02-31')).toBeNull();
		expect(extractDate('2026-02-29')).toBeNull(); // 2026 is not a leap year
		expect(extractDate('2026-04-31')).toBeNull();
		expect(extractDate('2026-13-01')).toBeNull();
		expect(extractDate('31.02.2026')).toBeNull();
		expect(extractDate('31-04-2026')).toBeNull();
		expect(extractDate('Feb 31, 2026')).toBeNull();
		expect(extractDate('Feb 29, 2026')).toBeNull();
	});

	it('continues to parse valid ISO, leap-year, EU, YYYY-MM, and natural dates accurately', () => {
		expect(formatDateUTC(extractDate('2026-03-15')!)).toBe('2026-03-15');
		expect(formatDateUTC(extractDate('2024-02-29')!)).toBe('2024-02-29'); // valid leap day
		expect(formatDateUTC(extractDate('2026-03-15T14:30:00Z')!)).toBe('2026-03-15');
		expect(formatDateUTC(extractDate('15.03.2026')!)).toBe('2026-03-15');
		expect(formatDateUTC(extractDate('2026-07')!)).toBe('2026-07-01');
		expect(formatDateUTC(extractDate('Oct 15, 2024')!)).toBe('2024-10-15');
	});

	it('normalizes non-finite values to null via toFiniteNumber', () => {
		expect(toFiniteNumber(0)).toBe(0);
		expect(toFiniteNumber('42.5')).toBe(42.5);
		expect(toFiniteNumber(-3)).toBe(-3);
		expect(toFiniteNumber(NaN)).toBeNull();
		expect(toFiniteNumber(Infinity)).toBeNull();
		expect(toFiniteNumber('')).toBeNull();
		expect(toFiniteNumber('not-a-number')).toBeNull();
		expect(toFiniteNumber(undefined)).toBeNull();
	});
});

describe('B1 Regression: FormulaEngine (scientific notation, malformed getRecordValue, depth & length caps)', () => {
	it('evaluates scientific notation literals and small record values without corrupting "e"', () => {
		// Previously `1e-7` became `10-7 = 3` due to regex variable substitution of `e`
		expect(FormulaEngine.evaluateSafe('1e-7', {})).toBe(0);
		expect(FormulaEngine.evaluateSafe('1e-7 + 5', {})).toBe(5);
		expect(FormulaEngine.evaluateSafe('1e-7 * 1e9', {})).toBe(100);
		expect(FormulaEngine.evaluateSafe('2.5E+2', {})).toBe(250);
		expect(FormulaEngine.validateSyntax('1e-7 * 1e9').valid).toBe(true);

		const rec = makeRecord('Sci', { tiny: 1e-7, big: 1e6 });
		expect(FormulaEngine.evaluateSafe('tiny * 1e8', rec)).toBe(10);
		expect(FormulaEngine.evaluateSafe('tiny + 5', rec)).toBe(5);
		expect(FormulaEngine.evaluateSafe('big / 1e4', rec)).toBe(100);
	});

	it('returns undefined instead of throwing when getRecordValue hits a malformed formula', () => {
		const rec = makeRecord('Broken', { pages: 300 });
		const formulas = {
			unclosed: '(pages + 10',
			badTokens: 'pages ** 2',
			unsafeCall: 'window.alert(1)',
			tooLong: '1+'.repeat(600) + '1',
			good: 'pages / 10',
		};

		expect(() => FormulaEngine.getRecordValue(rec, 'formula.unclosed', formulas)).not.toThrow();
		expect(FormulaEngine.getRecordValue(rec, 'formula.unclosed', formulas)).toBeUndefined();
		expect(FormulaEngine.getRecordValue(rec, 'formula.badTokens', formulas)).toBeUndefined();
		expect(FormulaEngine.getRecordValue(rec, 'formula.unsafeCall', formulas)).toBeUndefined();
		expect(FormulaEngine.getRecordValue(rec, 'formula.tooLong', formulas)).toBeUndefined();
		expect(FormulaEngine.getRecordValue(rec, 'formula.good', formulas)).toBe(30);
	});

	it('prevents stack overflow on deeply nested parentheses while allowing normal nesting', () => {
		const deep = '('.repeat(200) + '1' + ')'.repeat(200);
		const check = FormulaEngine.validateSyntax(deep);
		expect(check.valid).toBe(false);
		expect(check.error).toMatch(/nesting depth/i);

		expect(() => FormulaEngine.evaluateSafe(deep, {})).toThrow(/nesting depth/i);

		const rec = makeRecord('Deep', { x: 1 });
		expect(FormulaEngine.getRecordValue(rec, 'formula.deep', { deep })).toBeUndefined();

		// Reasonable nesting still evaluates cleanly
		const moderate = '('.repeat(20) + '42' + ')'.repeat(20);
		expect(FormulaEngine.validateSyntax(moderate).valid).toBe(true);
		expect(FormulaEngine.evaluateSafe(moderate, {})).toBe(42);
	});

	it('rejects expressions exceeding MAX_EXPR_LENGTH (1024 chars)', () => {
		const overlong = '1+'.repeat(520) + '1';
		expect(overlong.length).toBeGreaterThan(1024);
		expect(FormulaEngine.validateSyntax(overlong).valid).toBe(false);
		expect(() => FormulaEngine.evaluateSafe(overlong, {})).toThrow(/maximum length/i);
	});
});

describe('B1 Regression: sanitizeImportedSettings (security & v2 settings preservation)', () => {
	it('strips __proto__, constructor, and prototype keys at all levels without polluting Object.prototype', () => {
		const payload = JSON.stringify({
			themeMode: 'dark',
			spaces: [
				{
					id: 'books',
					name: 'Books',
					source: { mode: 'folder', value: 'Books' },
					formulas: {
						valid: 'pages * 2',
					},
					widgets: [{ id: 'w1', type: 'metric', title: 'Total', field: 'pages', span: 4 }],
				},
			],
		});
		// Inject forbidden keys into raw JSON string (cannot use object literal for __proto__)
		const maliciousJson = payload
			.replace(
				'"themeMode":"dark",',
				'"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted2":true}},"prototype":{"polluted3":true},"themeMode":"dark",',
			)
			.replace(
				'"valid":"pages * 2"',
				'"__proto__":"1+1","constructor":"1+1","prototype":"1+1","valid":"pages * 2"',
			)
			.replace(
				'"value":"Books"',
				'"value":"Books","__proto__":{"nestedPolluted":true}',
			);

		const sanitized = sanitizeImportedSettings(maliciousJson);
		expect(({} as Record<string, unknown>).polluted).toBeUndefined();
		expect(({} as Record<string, unknown>).polluted2).toBeUndefined();
		expect(({} as Record<string, unknown>).polluted3).toBeUndefined();
		expect(({} as Record<string, unknown>).nestedPolluted).toBeUndefined();
		expect(Object.prototype.hasOwnProperty.call(sanitized, '__proto__')).toBe(false);
		expect(Object.prototype.hasOwnProperty.call(sanitized, 'constructor')).toBe(false);
		expect(Object.prototype.hasOwnProperty.call(sanitized, 'prototype')).toBe(false);
		expect(Object.prototype.hasOwnProperty.call(sanitized.spaces[0].source, '__proto__')).toBe(false);
		expect(Object.keys(sanitized.spaces[0].formulas)).toEqual(['valid']);
	});

	it('rejects null, array, primitive, and missing-spaces JSON payloads', () => {
		expect(() => sanitizeImportedSettings('null')).toThrow();
		expect(() => sanitizeImportedSettings('[]')).toThrow();
		expect(() => sanitizeImportedSettings('[1, 2, 3]')).toThrow();
		expect(() => sanitizeImportedSettings('"hello"')).toThrow();
		expect(() => sanitizeImportedSettings('42')).toThrow();
		expect(() => sanitizeImportedSettings('{"spaces": "not-an-array"}')).toThrow();
	});

	it('validates hex colors and strips invalid formulas across space formulas, widgets, metrics, hero & bento items', () => {
		const raw = JSON.stringify({
			accentHex: 'red; background:url(javascript:alert(1))',
			background: {
				mode: 'gradient',
				colorA: '#12345', // invalid 5-digit hex
				colorB: '#0fA',    // valid 3-digit hex
				style: 'radial',
				intensity: 0.45,
			},
			spaces: [
				{
					id: 'games',
					name: 'Games',
					source: { mode: 'folder', value: 'Games' },
					formulas: {
						hours: 'minutes / 60',
						injected: 'window.alert(1)',
						broken: '(minutes + ',
					},
					widgets: [
						{ id: 'w-ok', type: 'formula', title: 'OK', field: 'minutes', span: 4, formulaExpr: 'minutes / 60' },
						{ id: 'w-bad', type: 'formula', title: 'Bad', field: 'minutes', span: 4, formulaExpr: 'window.alert(1)' },
					],
					indexStrip: [
						{ id: 'ix-bad', label: 'Bad', field: 'minutes', aggregation: 'formula', formulaExpr: '(((1' },
					],
					homeHeroMetrics: [
						{ id: 'h1', metric: { id: 'm1', label: 'Bad', field: 'minutes', aggregation: 'formula', formulaExpr: 'eval(1)' } },
					],
					profileBentoItems: [
						{ id: 'b1', metric: { id: 'm2', label: 'Good', field: 'minutes', aggregation: 'formula', formulaExpr: 'minutes * 2' } },
						{ id: 'b2', metric: { id: 'm3', label: 'Bad', field: 'minutes', aggregation: 'formula', formulaExpr: '1 + (' } },
					],
				},
			],
		});

		const sanitized = sanitizeImportedSettings(raw);
		expect(sanitized.accentHex).toBe(DEFAULT_SETTINGS.accentHex);
		expect(sanitized.background.colorA).toBe(DEFAULT_BACKGROUND.colorA);
		expect(sanitized.background.colorB).toBe('#0fA');

		const sp = sanitized.spaces[0];
		expect(sp.formulas).toEqual({ hours: 'minutes / 60' });
		expect(sp.widgets[0].formulaExpr).toBe('minutes / 60');
		expect(sp.widgets[1].formulaExpr).toBeUndefined();
		expect(sp.indexStrip[0].formulaExpr).toBeUndefined();
		expect(sp.homeHeroMetrics?.[0].metric?.formulaExpr).toBeUndefined();
		expect(sp.profileBentoItems?.[0].metric?.formulaExpr).toBe('minutes * 2');
		expect(sp.profileBentoItems?.[1].metric?.formulaExpr).toBeUndefined();
	});

	it('preserves all v2 top-level and per-space settings cleanly', () => {
		const raw = JSON.stringify({
			schemaVersion: 2,
			themeMode: 'dark',
			locale: 'tr',
			accentHex: '#C4452B',
			activeView: 'notes',
			headerTabs: ['home', 'records', 'notes', 'profile', 'invalid-tab'],
			profile: {
				displayName: 'Saim',
				bio: 'Curated archive',
				avatarPath: 'Assets/avatar.png',
				bannerPath: 'Assets/banner.jpg',
				bannerFocusY: 42,
				showBanner: true,
			},
			ambient: {
				season: 'autumn',
				animated: false,
			},
			statsOverview: {
				builtins: [
					{ id: 'archive_mix', span: 6, viewMode: 'bar' },
					{ id: 'cross_activity', span: 6 },
					{ id: 'unified_heatmap', span: 12, hidden: true },
				],
				dateSourceBySpace: { films: 'watchedDate' },
			},
			spaces: [
				{
					id: 'films',
					name: 'Films',
					source: {
						mode: 'folder',
						value: 'Media/Films',
						extraFilters: {
							logic: 'or',
							rules: [{ id: 'r1', property: 'watched', operator: 'is', value: 'true' }],
						},
					},
					roles: { primaryDate: 'watchedDate', coverImage: 'poster' },
					features: {
						calendarEnabled: true,
						diaryEnabled: true,
						diaryLayout: 'posters',
						diaryRatingField: 'score',
						diaryRatingScale: 10,
						diaryPosterStyle: { cardSize: 150, imageFit: 'cover', aspectRatio: 1.5 },
						notesEnabled: true,
						notesSourceMode: 'heading',
						notesHeading: 'Review',
						notesProperty: 'reviewText',
					},
					pinnedFavorites: ['Media/Films/A.md', 'Media/Films/B.md'],
					homeHeroMetrics: [{ id: 'hh1', preset: 'total' }],
					homeBlocks: [{ id: 'hb1', type: 'custom_shelf', ruleMode: 'all', sortField: 'title', sortDir: 'asc' }],
					homePosterStyle: { cardSize: 130, imageFit: 'contain', aspectRatio: 1.5 },
					profileBentoItems: [{ id: 'pb1', preset: 'about' }, { id: 'pb2', preset: 'top_category', field: 'genre' }],
					profileShowBento: true,
					profileShowFavorites: false,
					profileCategoryField: 'genre',
					pinnedLinkProperties: [{ property: 'imdb', label: 'IMDb' }, 'letterboxd'],
					propertyFormats: { runtime: { mode: 'duration_min', display: 'hm', decimals: 0 } },
				},
			],
		});

		const out = sanitizeImportedSettings(raw);
		expect(out.activeView).toBe('notes');
		expect(out.headerTabs).toEqual(['home', 'records', 'notes', 'profile']);
		expect(out.profile).toEqual({
			displayName: 'Saim',
			bio: 'Curated archive',
			avatarPath: 'Assets/avatar.png',
			bannerPath: 'Assets/banner.jpg',
			bannerFocusY: 42,
			showBanner: true,
		});
		expect(out.ambient).toEqual({ season: 'autumn', animated: false });
		expect(out.statsOverview).toEqual({
			builtins: [
				{ id: 'archive_mix', span: 6, viewMode: 'bar' },
				{ id: 'cross_activity', span: 6 },
				{ id: 'unified_heatmap', span: 12, hidden: true },
			],
			dateSourceBySpace: { films: 'watchedDate' },
		});

		const sp = out.spaces[0];
		expect(sp.source.extraFilters?.logic).toBe('or');
		expect(sp.features.notesEnabled).toBe(true);
		expect(sp.features.notesSourceMode).toBe('heading');
		expect(sp.features.notesHeading).toBe('Review');
		expect(sp.features.notesProperty).toBe('reviewText');
		expect(sp.features.diaryLayout).toBe('posters');
		expect(sp.features.diaryRatingField).toBe('score');
		expect(sp.features.diaryRatingScale).toBe(10);
		expect(sp.pinnedFavorites).toEqual(['Media/Films/A.md', 'Media/Films/B.md']);
		expect(sp.homeHeroMetrics).toEqual([{ id: 'hh1', preset: 'total' }]);
		expect(sp.profileBentoItems).toEqual([
			{ id: 'pb1', preset: 'about' },
			{ id: 'pb2', preset: 'top_category', field: 'genre' },
		]);
		expect(sp.profileShowFavorites).toBe(false);
		expect(sp.profileCategoryField).toBe('genre');
		expect(sp.pinnedLinkProperties).toEqual([
			{ property: 'imdb', label: 'IMDb' },
			{ property: 'letterboxd' },
		]);
		expect(sp.propertyFormats?.runtime?.mode).toBe('duration_min');
	});
});

describe('B1 Regression: resolveUniversalShelf sorting (string, date, numeric with NaN)', () => {
	const monthsShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
	const space = makeSpace();

	it('sorts by string sortField in both asc and desc despite toNumber() returning NaN', () => {
		const records = [
			makeRecord('R1', { director: 'Nolan' }),
			makeRecord('R2', { director: 'Akerman' }),
			makeRecord('R3', { director: 'Villeneuve' }),
		];

		const ascBlock: HomeBlockConfig = {
			id: 'b-str-asc',
			type: 'custom_shelf',
			ruleMode: 'all',
			sortField: 'director',
			sortDir: 'asc',
		};
		const asc = resolveUniversalShelf({ space, records, block: ascBlock, todayIso: '2026-04-01', monthsShort });
		expect(asc.items.map(i => i.rec.fields.director)).toEqual(['Akerman', 'Nolan', 'Villeneuve']);

		const descBlock: HomeBlockConfig = { ...ascBlock, sortDir: 'desc' };
		const desc = resolveUniversalShelf({ space, records, block: descBlock, todayIso: '2026-04-01', monthsShort });
		expect(desc.items.map(i => i.rec.fields.director)).toEqual(['Villeneuve', 'Nolan', 'Akerman']);
	});

	it('sorts by date sortField in both asc and desc despite toNumber() returning NaN', () => {
		const records = [
			makeRecord('Mid', { releaseDate: '2025-06-15' }),
			makeRecord('Old', { releaseDate: '2023-01-10' }),
			makeRecord('New', { releaseDate: '2026-11-20' }),
			makeRecord('NoDate', {}),
		];

		const ascBlock: HomeBlockConfig = {
			id: 'b-date-asc',
			type: 'custom_shelf',
			ruleMode: 'all',
			sortField: 'releaseDate',
			sortDir: 'asc',
		};
		const asc = resolveUniversalShelf({ space, records, block: ascBlock, todayIso: '2026-04-01', monthsShort });
		expect(asc.items.map(i => i.rec.title)).toEqual(['Old', 'Mid', 'New', 'NoDate']);

		const descBlock: HomeBlockConfig = { ...ascBlock, sortDir: 'desc' };
		const desc = resolveUniversalShelf({ space, records, block: descBlock, todayIso: '2026-04-01', monthsShort });
		expect(desc.items.map(i => i.rec.title)).toEqual(['New', 'Mid', 'Old', 'NoDate']);
	});

	it('sorts numeric sortField numerically and keeps missing/non-numeric entries after valid numbers', () => {
		const records = [
			makeRecord('Ten', { hours: 10 }),
			makeRecord('Two', { hours: 2 }),
			makeRecord('Missing', {}),
			makeRecord('Fifty', { hours: 50 }),
		];

		const descBlock: HomeBlockConfig = {
			id: 'b-num-desc',
			type: 'custom_shelf',
			ruleMode: 'all',
			sortField: 'hours',
			sortDir: 'desc',
		};
		const desc = resolveUniversalShelf({ space, records, block: descBlock, todayIso: '2026-04-01', monthsShort });
		expect(desc.items.map(i => i.rec.title)).toEqual(['Fifty', 'Ten', 'Two', 'Missing']);
	});
});

describe('B1 Regression: DiaryIndex NaN rating safety & Inspector link URL validation', () => {
	it('normalizes missing/non-numeric Diary ratings to null and keeps unrated entries last in both directions', () => {
		const space = makeSpace();
		const schema: PropertyDescriptor[] = [
			{ key: 'endDate', type: 'date', kind: 'note', coverage: 1, sampleValues: [] },
			{ key: 'rating', type: 'number', kind: 'note', coverage: 0.5, sampleValues: [] },
		];
		const records = [
			makeRecord('Low', { endDate: '2026-04-02', rating: 5 }),
			makeRecord('BadStr', { endDate: '2026-04-03', rating: 'TBD' }),
			makeRecord('High', { endDate: '2026-04-01', rating: 9 }),
			makeRecord('Empty', { endDate: '2026-04-04' }),
		];

		const { parsed } = parseDiaryRecords(space, records, schema, 'startDate', 'endDate');
		const unrated = parsed.filter(p => p.rec.title === 'BadStr' || p.rec.title === 'Empty');
		expect(unrated.every(p => p.ratingRaw === null)).toBe(true);

		const desc = buildDiaryEventStream(parsed, 'completed', 'rating-desc').events;
		expect(desc.slice(0, 2).map(e => e.rec.title)).toEqual(['High', 'Low']);
		expect(desc.slice(2).map(e => e.ratingRaw)).toEqual([null, null]);

		const asc = buildDiaryEventStream(parsed, 'completed', 'rating-asc').events;
		expect(asc.slice(0, 2).map(e => e.rec.title)).toEqual(['Low', 'High']);
		expect(asc.slice(2).map(e => e.ratingRaw)).toEqual([null, null]);
	});

	it('restricts Inspector external links to http(s) and safe steam:// prefixes', () => {
		expect(isExternalLinkValue('https://example.com/item')).toBe('https://example.com/item');
		expect(isExternalLinkValue('http://localhost:3000')).toBe('http://localhost:3000/');
		expect(isExternalLinkValue('steam://store/1091500')).toBe('steam://store/1091500');
		expect(isExternalLinkValue('steam://openurl/https://store.steampowered.com')).toBe('steam://openurl/https://store.steampowered.com');

		expect(isExternalLinkValue('javascript:alert(1)')).toBeNull();
		expect(isExternalLinkValue('file:///C:/Windows/win.ini')).toBeNull();
		expect(isExternalLinkValue('data:text/html,<script>alert(1)</script>')).toBeNull();
		expect(isExternalLinkValue('steam://rungameid/1091500')).toBeNull();
		expect(isExternalLinkValue('steam://store/')).toBeNull();
	});
});
