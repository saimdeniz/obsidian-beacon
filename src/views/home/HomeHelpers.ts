import { safeStr } from '../../core/utils';
import type {
	HomeBlockConfig,
	HomeShelfFilterOp,
	HomeShelfRuleMode,
	PosterDisplayConfig,
	PropertyDescriptor,
	SpaceConfig,
	VaultRecord,
} from '../../types';
import { FormulaEngine } from '../../core/FormulaEngine';
import { extractDate, formatDateUTC, toNumber } from '../../core/DateUtils';
import { uid } from '../../core/utils';
import {
	applyPosterDisplayVars,
	openPosterDisplayPopover,
} from '../../ui/primitives/PosterDisplayPopover';
import { t } from '../../i18n';
import { resolveSpacePosterStyle } from '../calendar/CalendarHelpers';

export const DEFAULT_OVERVIEW_POSTER_STYLE: PosterDisplayConfig = {
	cardSize: 146,
	imageFit: 'cover',
	aspectRatio: 1.5,
};

export function blockUid(): string {
	return uid('hb');
}

/** Returns candidate categorical note property keys (list properties first, excluding cover, ID/title/URL/path, and high-cardinality text). */
export function getCategoryCandidateFields(schema: PropertyDescriptor[], coverKey?: string): string[] {
	const valid = schema.filter(p =>
		p.kind === 'note' &&
		(p.type === 'list' || p.type === 'text') &&
		p.key !== coverKey &&
		!/title|name|url|image|source|id$|path/i.test(p.key) &&
		!(p.type === 'text' && p.distinctCount && p.nonEmptyCount && p.nonEmptyCount >= 8 && (p.distinctCount / p.nonEmptyCount) > 0.55),
	);
	const lists = valid.filter(p => p.type === 'list').map(p => p.key);
	const texts = valid.filter(p => p.type !== 'list').map(p => p.key);
	return [...lists, ...texts];
}

/** Picks a smart categorical property (never unique title/ID fields). */
export function pickSmartCategoryField(schema: PropertyDescriptor[], coverKey?: string): string | undefined {
	return getCategoryCandidateFields(schema, coverKey)[0];
}

/** Extracts top distinct values for a text/list property (sorted by frequency) for autocomplete. */
export function collectDistinctPropValues(
	records: VaultRecord[],
	space: SpaceConfig,
	propKey: string,
	max = 36,
): { value: string; count: number }[] {
	const counts = new Map<string, number>();
	for (const r of records) {
		const raw = FormulaEngine.getRecordValue(r, propKey, space.formulas);
		if (raw === null || raw === undefined || raw === '') continue;
		const vals = Array.isArray(raw) ? raw : [raw];
		for (const v of vals) {
			const s = String(v ?? '').trim();
			if (!s) continue;
			counts.set(s, (counts.get(s) ?? 0) + 1);
		}
	}
	return [...counts.entries()]
		.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
		.slice(0, max)
		.map(([value, count]) => ({ value, count }));
}

export interface InProgressHit {
	space: SpaceConfig;
	rec: VaultRecord;
	meta: string;
	sortTs: number;
}

export interface OnThisDayHit {
	rec: VaultRecord;
	date: Date;
	iso: string;
	year: number;
	yearsAgo: number;
}

/**
 * Resolves records whose chosen date property matches today's month & day in strictly previous years.
 * Uses local wall-clock month/day/year for "today" against UTC-parsed YAML dates (zero hardcoding).
 */
export function resolveOnThisDay(params: {
	space: SpaceConfig;
	records: VaultRecord[];
	dateField?: string;
	today?: Date;
}): { field?: string; hits: OnThisDayHit[] } {
	const { space, records, dateField } = params;
	const now = params.today ?? new Date();
	const targetMonth = now.getMonth();
	const targetDay = now.getDate();
	const curYear = now.getFullYear();
	const df = dateField || space.features.diaryEndDate || space.roles.primaryDate || space.features.diaryStartDate;
	if (!df) return { field: undefined, hits: [] };

	const hits: OnThisDayHit[] = [];
	for (const rec of records) {
		const d = extractDate(FormulaEngine.getRecordValue(rec, df, space.formulas));
		if (!d) continue;
		const yr = d.getUTCFullYear();
		if (yr < curYear && d.getUTCMonth() === targetMonth && d.getUTCDate() === targetDay) {
			hits.push({
				rec,
				date: d,
				iso: formatDateUTC(d),
				year: yr,
				yearsAgo: curYear - yr,
			});
		}
	}
	hits.sort((a, b) => b.year - a.year || a.rec.title.localeCompare(b.rec.title));
	return { field: df, hits };
}

export function getEffectiveRuleMode(block: HomeBlockConfig): HomeShelfRuleMode {
	if (block.ruleMode) return block.ruleMode;
	if (block.filterProp) return 'property_match';
	if (block.type === 'on_this_day') return 'date_on_this_day';
	if (block.type === 'upcoming') return 'date_upcoming';
	if (block.type === 'recent') return 'date_recent';
	if (block.type === 'in_progress') return 'date_span';
	return 'all';
}

export function matchShelfProperty(
	raw: unknown,
	op: HomeShelfFilterOp,
	expected: string,
): boolean {
	const isEmpty = raw === null || raw === undefined || raw === '' || (Array.isArray(raw) && raw.length === 0);
	if (op === 'not_empty') return !isEmpty;

	const target = expected.trim().toLowerCase();
	const values = Array.isArray(raw)
		? raw.map(v => String(v ?? '').trim().toLowerCase()).filter(Boolean)
		: isEmpty
		? []
		: [typeof raw === 'boolean' ? String(raw) : safeStr(raw).trim().toLowerCase()];

	if (op === 'is') {
		if (!target) return !isEmpty;
		return values.some(v => v === target);
	}
	if (op === 'is_not') {
		if (!target) return isEmpty;
		return !values.some(v => v === target);
	}
	// contains
	if (!target) return !isEmpty;
	return values.some(v => v.includes(target));
}

export interface UniversalShelfItem {
	rec: VaultRecord;
	badge?: string;
	meta?: string;
	sortVal: number | string;
}

/**
 * 100% Generic, Schema-Agnostic Shelf Resolver:
 * Works for ANY user's YAML properties (Games, Books, Movies, Tasks, Research, etc.)
 * with zero hardcoded property names.
 */
export function resolveUniversalShelf(params: {
	space: SpaceConfig;
	records: VaultRecord[];
	block: HomeBlockConfig;
	todayIso: string;
	monthsShort: readonly string[];
}): { metaLabel: string; items: UniversalShelfItem[] } {
	const { space, records, block, todayIso, monthsShort } = params;
	const mode = getEffectiveRuleMode(block);
	const items: UniversalShelfItem[] = [];
	let metaLabel: string;

	const mtimeOf = (r: VaultRecord): number => extractDate(r.fileFields['file.mtime'])?.getTime() ?? 0;

	if (mode === 'date_span') {
		const startKey = block.startDateField || space.features.diaryStartDate;
		const endKey = block.endDateField || space.features.diaryEndDate;
		metaLabel = startKey ? `${startKey}${endKey ? ` → !${endKey}` : ''}` : '';
		if (startKey) {
			for (const rec of records) {
				const ds = extractDate(FormulaEngine.getRecordValue(rec, startKey, space.formulas));
				const de = endKey ? extractDate(FormulaEngine.getRecordValue(rec, endKey, space.formulas)) : null;
				if (ds && !de) {
					const iso = formatDateUTC(ds);
					items.push({ rec, badge: iso.slice(5), meta: iso, sortVal: ds.getTime() });
				}
			}
		}
	} else if (mode === 'date_upcoming') {
		const df = block.dateField || space.calendarDateField || space.roles.primaryDate;
		metaLabel = df ?? '';
		if (df) {
			for (const rec of records) {
				const d = extractDate(FormulaEngine.getRecordValue(rec, df, space.formulas));
				if (!d) continue;
				const iso = formatDateUTC(d);
				if (iso >= todayIso) {
					items.push({
						rec,
						badge: `${monthsShort[d.getUTCMonth()].toUpperCase()} ${String(d.getUTCDate()).padStart(2, '0')}`,
						meta: iso,
						sortVal: d.getTime(),
					});
				}
			}
		}
	} else if (mode === 'date_recent') {
		const df = block.dateField || space.features.diaryEndDate || space.roles.primaryDate;
		metaLabel = df ?? '';
		if (df) {
			for (const rec of records) {
				const d = extractDate(FormulaEngine.getRecordValue(rec, df, space.formulas));
				if (d) {
					const iso = formatDateUTC(d);
					items.push({ rec, badge: iso.slice(5), meta: iso, sortVal: d.getTime() });
				}
			}
		}
	} else if (mode === 'date_on_this_day') {
		const res = resolveOnThisDay({ space, records, dateField: block.dateField });
		const now = new Date();
		const mdLabel = `${monthsShort[now.getMonth()]} ${String(now.getDate()).padStart(2, '0')}`;
		metaLabel = res.field ? `${mdLabel} · ${res.field}` : mdLabel;
		for (const hit of res.hits) {
			items.push({
				rec: hit.rec,
				badge: String(hit.year),
				meta: t('otd_years_ago', { n: hit.yearsAgo }),
				sortVal: hit.date.getTime(),
			});
		}
	} else if (mode === 'property_match') {
		const prop = block.filterProp;
		const op: HomeShelfFilterOp = block.filterOp ?? 'is';
		const val = block.filterVal ?? 'true';
		metaLabel = prop
			? op === 'not_empty' ? `${prop}` : `${prop} ${op === 'is_not' ? '≠' : op === 'contains' ? '~' : '='} ${val}`
			: '';
		if (prop) {
			for (const rec of records) {
				const raw = FormulaEngine.getRecordValue(rec, prop, space.formulas);
				if (matchShelfProperty(raw, op, val)) {
					const displayBadge = typeof raw === 'boolean'
						? (raw ? prop : undefined)
						: Array.isArray(raw)
						? String(raw[0] ?? '')
						: raw !== undefined && raw !== null ? safeStr(raw) : undefined;
					items.push({
						rec,
						badge: displayBadge && displayBadge.length <= 18 ? displayBadge : undefined,
						meta: undefined,
						sortVal: mtimeOf(rec),
					});
				}
			}
		}
	} else {
		// mode === 'all'
		metaLabel = block.sortField && !block.sortField.startsWith('__') ? block.sortField : '';
		for (const rec of records) {
			items.push({ rec, sortVal: mtimeOf(rec) });
		}
	}

	// Universal Sorting (Auto OR explicit sortField + sortDir)
	const sortField = block.sortField || '';
	const defaultDir: 'asc' | 'desc' = mode === 'date_upcoming' ? 'asc' : 'desc';
	const dir: 'asc' | 'desc' = block.sortDir ?? defaultDir;
	const mult = dir === 'asc' ? 1 : -1;

	if (!sortField) {
		items.sort((a, b) => {
			if (typeof a.sortVal === 'number' && typeof b.sortVal === 'number') {
				return (a.sortVal - b.sortVal) * mult;
			}
			return String(a.sortVal).localeCompare(String(b.sortVal)) * mult;
		});
	} else if (sortField === '__title') {
		items.sort((a, b) => a.rec.title.localeCompare(b.rec.title) * mult);
	} else if (sortField === '__mtime') {
		items.sort((a, b) => (mtimeOf(a.rec) - mtimeOf(b.rec)) * mult);
	} else {
		items.sort((a, b) => {
			const va = FormulaEngine.getRecordValue(a.rec, sortField, space.formulas);
			const vb = FormulaEngine.getRecordValue(b.rec, sortField, space.formulas);
			const na = toNumber(va);
			const nb = toNumber(vb);
			const hasNa = Number.isFinite(na);
			const hasNb = Number.isFinite(nb);
			if (hasNa && hasNb) return (na - nb) * mult;
			const da = extractDate(va);
			const db = extractDate(vb);
			if (da && db) return (da.getTime() - db.getTime()) * mult;
			if (hasNa || da) return -1;
			if (hasNb || db) return 1;
			return safeStr(va).localeCompare(safeStr(vb)) * mult;
		});
	}

	return {
		metaLabel: metaLabel ? `${metaLabel} · ${items.length}` : String(items.length),
		items,
	};
}

/**
 * Resolves In Progress records for a Space:
 * - Honors explicit block `filterProp` / `filterVal` / `startDateField` / `endDateField`
 * - Falls back cleanly to `diaryStartDate && !diaryEndDate`
 */
export function resolveSpaceInProgress(
	space: SpaceConfig,
	records: VaultRecord[],
	blockOverride?: Pick<HomeBlockConfig, 'ruleMode' | 'filterProp' | 'filterOp' | 'filterVal' | 'startDateField' | 'endDateField'>,
): InProgressHit[] {
	const cfgBlock = blockOverride ?? space.homeBlocks?.find(b => b.type === 'in_progress');
	const startKey = cfgBlock?.startDateField || space.features.diaryStartDate;
	const endKey = cfgBlock?.endDateField || space.features.diaryEndDate;
	const useProp = cfgBlock?.ruleMode === 'property_match' || (!cfgBlock?.ruleMode && Boolean(cfgBlock?.filterProp));

	const items: InProgressHit[] = [];
	if (useProp && cfgBlock?.filterProp) {
		const op: HomeShelfFilterOp = cfgBlock.filterOp ?? 'is';
		const val = cfgBlock.filterVal ?? 'true';
		for (const rec of records) {
			const raw = FormulaEngine.getRecordValue(rec, cfgBlock.filterProp, space.formulas);
			if (matchShelfProperty(raw, op, val)) {
				const ds = startKey ? extractDate(FormulaEngine.getRecordValue(rec, startKey, space.formulas)) : null;
				const dp = !ds && space.roles.primaryDate ? extractDate(FormulaEngine.getRecordValue(rec, space.roles.primaryDate, space.formulas)) : null;
				const dt = ds ?? dp;
				items.push({
					space,
					rec,
					meta: dt ? formatDateUTC(dt) : `${cfgBlock.filterProp}`,
					sortTs: dt?.getTime() ?? extractDate(rec.fileFields['file.mtime'])?.getTime() ?? 0,
				});
			}
		}
	} else if (startKey) {
		for (const rec of records) {
			const ds = extractDate(FormulaEngine.getRecordValue(rec, startKey, space.formulas));
			const de = endKey ? extractDate(FormulaEngine.getRecordValue(rec, endKey, space.formulas)) : null;
			if (ds && !de) {
				items.push({ space, rec, meta: formatDateUTC(ds), sortTs: ds.getTime() });
			}
		}
	}
	items.sort((a, b) => b.sortTs - a.sortTs);
	return items;
}

export interface DatedHit {
	space: SpaceConfig;
	rec: VaultRecord;
	date: Date;
	iso: string;
}

export function resolveSpaceUpcoming(
	space: SpaceConfig,
	records: VaultRecord[],
	todayIso: string,
	dateFieldOverride?: string,
): { field?: string; items: DatedHit[] } {
	const spBlockField = space.homeBlocks?.find(b => b.type === 'upcoming')?.dateField;
	const df = dateFieldOverride || spBlockField || space.calendarDateField || space.roles.primaryDate;
	const items: DatedHit[] = [];
	if (df) {
		for (const rec of records) {
			const d = extractDate(FormulaEngine.getRecordValue(rec, df, space.formulas));
			if (!d) continue;
			const iso = formatDateUTC(d);
			if (iso >= todayIso) items.push({ space, rec, date: d, iso });
		}
		items.sort((a, b) => a.date.getTime() - b.date.getTime());
	}
	return { field: df, items };
}

/** Applies live CSS variables for Dashboard shelf cards (60fps zero-rerender updates!). */
export function applyHomePosterCssVars(el: HTMLElement, style: PosterDisplayConfig): void {
	applyPosterDisplayVars(el, 'home', style);
}

/**
 * Shared live Display popover (Card Size · Image Fit · Aspect Ratio) matching
 * Library's Configure View popover — works on both single-Space and All-Spaces Dashboard!
 */
export function openHomeDisplayPopover(params: {
	host: HTMLElement;
	space: SpaceConfig | null;
	showCardSize?: boolean;
	getOverride: () => PosterDisplayConfig | undefined;
	setOverride: (next: PosterDisplayConfig | undefined) => void;
	onApplyLive: (style: PosterDisplayConfig) => void;
	onSave: () => Promise<void>;
}): void {
	const { host, space, showCardSize = true, getOverride, setOverride, onApplyLive, onSave } = params;

	const resolveCurrent = (): PosterDisplayConfig =>
		space
			? resolveSpacePosterStyle(space, getOverride())
			: { ...DEFAULT_OVERVIEW_POSTER_STYLE, ...(getOverride() ?? {}) };

	const applyOverride = (next: PosterDisplayConfig): PosterDisplayConfig => {
		const existing = getOverride();
		if (existing) {
			existing.cardSize = next.cardSize;
			existing.imageFit = next.imageFit;
			existing.aspectRatio = next.aspectRatio;
			return existing;
		}
		const copy: PosterDisplayConfig = { ...next };
		setOverride(copy);
		return copy;
	};

	openPosterDisplayPopover({
		host,
		key: 'home-display-popover',
		align: 'right',
		width: '260px',
		value: resolveCurrent(),
		cardSize: showCardSize ? { min: 100, max: 240, step: 4 } : false,
		aspectRatio: { min: 0.6, max: 2.0, step: 0.05 },
		onInput: (next) => {
			onApplyLive(applyOverride(next));
		},
		onChange: async (next) => {
			onApplyLive(applyOverride(next));
			await onSave();
		},
		resetToDefault: {
			label: space ? t('hist_display_reset') : t('hdr_reset'),
			visible: Boolean(getOverride()),
			onReset: async () => {
				setOverride(undefined);
				onApplyLive(resolveCurrent());
				await onSave();
			},
		},
	});
}
