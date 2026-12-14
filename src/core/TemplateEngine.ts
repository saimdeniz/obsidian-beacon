import type {
	IndexMetricConfig,
	PropertyDescriptor,
	SpaceConfig,
	VaultRecord,
	WidgetConfig,
} from '../types';
import { isValueEmpty } from './QueryEngine';
import { toNumber } from './DateUtils';

export type TemplateId = 'overview' | 'cadence' | 'catalog' | 'minimal';

export interface DashboardTemplate {
	id: TemplateId;
	icon: string;
	titleKey: 'tpl_overview_title' | 'tpl_cadence_title' | 'tpl_catalog_title' | 'tpl_minimal_title';
	descKey: 'tpl_overview_desc' | 'tpl_cadence_desc' | 'tpl_catalog_desc' | 'tpl_minimal_desc';
	widgets: WidgetConfig[];
	indexStrip: IndexMetricConfig[];
	/** Live detected field names showcased to the user on the template card preview. */
	previewFields: string[];
	/** True when the Space has enough matching properties for this template to shine. */
	recommended?: boolean;
}

interface AnalyzedProp {
	desc: PropertyDescriptor;
	distinctCount: number;
	nonEmptyCount: number;
	topValue?: string;
	trueRatio?: number;
	isLikelyId: boolean;
	isLikelyUrlOrAsset: boolean;
}

interface SchemaProfile {
	dates: string[];
	rangeStart?: string;
	rangeEnd?: string;
	booleans: AnalyzedProp[];
	lowCats: AnalyzedProp[];  // 2..8 distinct values (ideal for Donut / Progress)
	midCats: AnalyzedProp[];  // 3..45 distinct values (ideal for Distribution / Treemap)
	numbers: AnalyzedProp[];  // Quantitative numeric fields (excludes ID-like numbers)
}

let tplSeq = 0;
function makeId(prefix: string): string {
	tplSeq = (tplSeq + 1) % 100000;
	return `${prefix}-${Date.now().toString(36)}-${tplSeq}`;
}

/** Formats camelCase / snake_case / kebab-case property keys cleanly without hardcoding names. */
export function formatPropertyTitle(key: string): string {
	const clean = key.replace(/^formula\./, '').replace(/^file\./, '');
	const spaced = clean
		.replace(/([a-z0-9])([A-Z])/g, '$1 $2')
		.replace(/[_-]+/g, ' ')
		.trim();
	if (!spaced) return key;
	return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** Analyzes live Space records & schema to classify properties by statistical shape (zero hardcoding). */
function analyzeSchemaProfile(
	space: SpaceConfig,
	records: VaultRecord[],
	schema: PropertyDescriptor[],
): SchemaProfile {
	const sample = records.length > 600 ? records.slice(0, 600) : records;
	const noteProps = schema.filter(
		p => p.kind === 'note' && p.key !== space.roles.coverImage && p.key !== 'title',
	);

	const analyzed: AnalyzedProp[] = [];
	for (const desc of noteProps) {
		const counts = new Map<string, number>();
		let nonEmpty = 0;
		let trueCount = 0;
		let urlHits = 0;
		let numericMax = -Infinity;

		for (const rec of sample) {
			const raw = rec.fields[desc.key];
			if (isValueEmpty(raw)) continue;
			nonEmpty++;

			if (desc.type === 'boolean') {
				if (raw === true || String(raw).toLowerCase() === 'true') trueCount++;
				continue;
			}
			if (desc.type === 'number') {
				const n = toNumber(raw, NaN);
				if (!isNaN(n)) {
					if (n > numericMax) numericMax = n;
					counts.set(String(n), (counts.get(String(n)) ?? 0) + 1);
				}
				continue;
			}
			if (Array.isArray(raw)) {
				for (const item of raw) {
					const s = String(item ?? '').trim();
					if (!s) continue;
					if (/^https?:\/\/|\.(png|jpe?g|webp|gif|svg)$/i.test(s)) urlHits++;
					counts.set(s, (counts.get(s) ?? 0) + 1);
				}
			} else {
				const s = String(raw).trim();
				if (s) {
					if (/^https?:\/\/|\.(png|jpe?g|webp|gif|svg)$/i.test(s)) urlHits++;
					counts.set(s, (counts.get(s) ?? 0) + 1);
				}
			}
		}

		let topValue: string | undefined;
		let topCount = 0;
		for (const [k, c] of counts.entries()) {
			if (c > topCount) {
				topCount = c;
				topValue = k;
			}
		}

		const distinctCount = counts.size;
		const distinctRatio = nonEmpty > 0 ? distinctCount / nonEmpty : 1;
		const isLikelyUrlOrAsset = nonEmpty > 0 && (urlHits / nonEmpty > 0.35 || /url|image|cover|poster|thumb|link$/i.test(desc.key));
		const isLikelyId =
			desc.type === 'number' &&
			(/(^|_)id$|Id$/.test(desc.key) || (nonEmpty >= 10 && distinctRatio > 0.92 && numericMax > 5000));

		analyzed.push({
			desc,
			distinctCount,
			nonEmptyCount: nonEmpty,
			topValue,
			trueRatio: desc.type === 'boolean' && nonEmpty > 0 ? trueCount / nonEmpty : undefined,
			isLikelyId,
			isLikelyUrlOrAsset,
		});
	}

	// Dates: prioritize configured Space roles first, then highest coverage note dates
	const dateSet = new Set<string>();
	const addDate = (k?: string) => {
		if (k && schema.some(p => p.key === k && p.type === 'date')) dateSet.add(k);
	};
	addDate(space.roles.primaryDate);
	addDate(space.features.diaryEndDate);
	addDate(space.features.diaryStartDate);
	for (const p of noteProps.filter(p => p.type === 'date').sort((a, b) => b.coverage - a.coverage)) {
		dateSet.add(p.key);
	}
	const dates = [...dateSet];

	const rangeStart = space.features.diaryStartDate && dates.includes(space.features.diaryStartDate)
		? space.features.diaryStartDate
		: undefined;
	const rangeEnd = space.features.diaryEndDate && dates.includes(space.features.diaryEndDate)
		? space.features.diaryEndDate
		: undefined;

	const booleans = analyzed
		.filter(a => a.desc.type === 'boolean' && a.desc.coverage >= 0.2 && (a.trueRatio ?? 0) > 0.02 && (a.trueRatio ?? 1) < 0.98)
		.sort((a, b) => b.desc.coverage - a.desc.coverage);

	const lowCats = analyzed
		.filter(
			a =>
				!a.isLikelyUrlOrAsset &&
				(a.desc.type === 'text' || a.desc.type === 'list') &&
				a.desc.coverage >= 0.15 &&
				a.distinctCount >= 2 &&
				a.distinctCount <= 8,
		)
		.sort((a, b) => b.desc.coverage - a.desc.coverage);

	const midCats = analyzed
		.filter(
			a =>
				!a.isLikelyUrlOrAsset &&
				(a.desc.type === 'list' || a.desc.type === 'text') &&
				a.desc.coverage >= 0.15 &&
				a.distinctCount >= 3 &&
				a.distinctCount <= 60,
		)
		.sort((a, b) => {
			// Favor list properties and higher coverage for rich Distributions & Treemaps
			const scoreA = a.desc.coverage + (a.desc.type === 'list' ? 0.25 : 0);
			const scoreB = b.desc.coverage + (b.desc.type === 'list' ? 0.25 : 0);
			return scoreB - scoreA;
		});

	const numbers = analyzed
		.filter(
			a =>
				a.desc.type === 'number' &&
				!a.isLikelyId &&
				a.desc.coverage >= 0.1 &&
				a.distinctCount >= 2,
		)
		.sort((a, b) => b.desc.coverage - a.desc.coverage);

	return { dates, rangeStart, rangeEnd, booleans, lowCats, midCats, numbers };
}

/**
 * Generates up to 4 zero-hardcoding, schema-optimized Editorial Dashboard templates
 * tailored to the Space's live scanned properties. Every widget span obeys `WIDGET_RULES`.
 */
export function generateDashboardTemplates(
	space: SpaceConfig,
	records: VaultRecord[],
	schema: PropertyDescriptor[],
): DashboardTemplate[] {
	const prof = analyzeSchemaProfile(space, records, schema);
	const primaryDate = prof.dates[0];
	const altDates = prof.dates.slice(1, 3);
	const primaryBool = prof.booleans[0];
	const primaryLow = prof.lowCats[0];
	const primaryMid = prof.midCats[0] ?? prof.lowCats[0];
	const secondMid = prof.midCats.find(m => m.desc.key !== primaryMid?.desc.key)
		?? prof.lowCats.find(m => m.desc.key !== primaryMid?.desc.key);
	const primaryNum = prof.numbers[0];

	const buildIndexStrip = (): IndexMetricConfig[] => {
		const strip: IndexMetricConfig[] = [
			{ id: makeId('ix'), label: space.name, field: 'file.name', aggregation: 'count' },
		];
		if (primaryNum) {
			strip.push({
				id: makeId('ix'),
				label: formatPropertyTitle(primaryNum.desc.key),
				field: primaryNum.desc.key,
				aggregation: 'avg',
			});
		}
		if (primaryBool) {
			strip.push({
				id: makeId('ix'),
				label: formatPropertyTitle(primaryBool.desc.key),
				field: primaryBool.desc.key,
				aggregation: 'percent_true',
			});
		} else if (primaryMid) {
			strip.push({
				id: makeId('ix'),
				label: formatPropertyTitle(primaryMid.desc.key),
				field: primaryMid.desc.key,
				aggregation: 'distinct',
			});
		}
		return strip;
	};

	const collectPreviewFields = (widgets: WidgetConfig[]): string[] => {
		const out: string[] = [];
		for (const w of widgets) {
			if (w.field && w.field !== 'file.name' && !out.includes(w.field)) out.push(w.field);
		}
		return out.slice(0, 4);
	};

	const templates: DashboardTemplate[] = [];

	// ── 1. Editorial Overview (Balanced · 4 widgets + Index Strip) ──────────
	{
		const widgets: WidgetConfig[] = [];
		// Row 1 (12 cols)
		if (primaryDate) {
			widgets.push({
				id: makeId('w'),
				type: 'heatmap',
				title: formatPropertyTitle(primaryDate),
				field: primaryDate,
				alternateFields: altDates.length ? altDates : undefined,
				span: 8,
			});
			if (primaryBool) {
				widgets.push({
					id: makeId('w'),
					type: 'progress',
					title: formatPropertyTitle(primaryBool.desc.key),
					field: primaryBool.desc.key,
					span: 4,
				});
			} else if (primaryLow) {
				widgets.push({
					id: makeId('w'),
					type: 'distribution',
					title: formatPropertyTitle(primaryLow.desc.key),
					field: primaryLow.desc.key,
					chartStyle: 'donut',
					topN: 6,
					span: 4,
				});
			} else {
				widgets.push({
					id: makeId('w'),
					type: 'metric',
					title: primaryNum ? formatPropertyTitle(primaryNum.desc.key) : space.name,
					field: primaryNum ? primaryNum.desc.key : 'file.name',
					aggregation: primaryNum ? 'avg' : 'count',
					span: 4,
				});
			}
		} else {
			widgets.push({
				id: makeId('w'),
				type: primaryBool ? 'progress' : 'metric',
				title: primaryBool ? formatPropertyTitle(primaryBool.desc.key) : space.name,
				field: primaryBool ? primaryBool.desc.key : 'file.name',
				aggregation: primaryBool ? undefined : 'count',
				span: 4,
			});
			if (primaryMid) {
				widgets.push({
					id: makeId('w'),
					type: 'treemap',
					title: formatPropertyTitle(primaryMid.desc.key),
					field: primaryMid.desc.key,
					topN: 10,
					span: 8,
				});
			} else {
				widgets.push({
					id: makeId('w'),
					type: 'coverage',
					title: 'Schema',
					field: 'file.name',
					span: 8,
				});
			}
		}

		// Row 2 (12 cols)
		if (primaryMid) {
			widgets.push({
				id: makeId('w'),
				type: 'distribution',
				title: formatPropertyTitle(primaryMid.desc.key),
				field: primaryMid.desc.key,
				chartStyle: 'bar-horizontal',
				topN: 8,
				span: 6,
			});
		}
		if (primaryNum) {
			widgets.push({
				id: makeId('w'),
				type: 'histogram',
				title: formatPropertyTitle(primaryNum.desc.key),
				field: primaryNum.desc.key,
				span: 6,
			});
		} else if (secondMid) {
			widgets.push({
				id: makeId('w'),
				type: 'treemap',
				title: formatPropertyTitle(secondMid.desc.key),
				field: secondMid.desc.key,
				topN: 10,
				span: 6,
			});
		} else if (primaryDate) {
			widgets.push({
				id: makeId('w'),
				type: 'activity',
				title: formatPropertyTitle(primaryDate),
				field: primaryDate,
				resolution: 'monthly',
				activityStyle: 'bar',
				stackByField: primaryLow?.desc.key,
				span: 6,
			});
		} else {
			widgets.push({
				id: makeId('w'),
				type: 'coverage',
				title: 'Completeness',
				field: 'file.name',
				span: 6,
			});
		}

		templates.push({
			id: 'overview',
			icon: 'layout-dashboard',
			titleKey: 'tpl_overview_title',
			descKey: 'tpl_overview_desc',
			widgets,
			indexStrip: buildIndexStrip(),
			previewFields: collectPreviewFields(widgets),
			recommended: true,
		});
	}

	// ── 2. Time & Cadence (Chronological focus · 3–5 widgets) ───────────────
	if (primaryDate) {
		const widgets: WidgetConfig[] = [
			{
				id: makeId('w'),
				type: 'heatmap',
				title: formatPropertyTitle(primaryDate),
				field: primaryDate,
				alternateFields: altDates.length ? altDates : undefined,
				span: 12,
			},
			{
				id: makeId('w'),
				type: 'activity',
				title: formatPropertyTitle(primaryDate),
				field: primaryDate,
				alternateFields: altDates.length ? altDates : undefined,
				resolution: 'monthly',
				activityStyle: 'bar',
				stackByField: primaryLow?.desc.key,
				span: 6,
			},
			{
				id: makeId('w'),
				type: 'weekday',
				title: formatPropertyTitle(primaryDate),
				field: primaryDate,
				span: 6,
			},
		];

		if (prof.rangeStart && prof.rangeEnd) {
			widgets.push({
				id: makeId('w'),
				type: 'histogram',
				title: `${formatPropertyTitle(prof.rangeStart)} → ${formatPropertyTitle(prof.rangeEnd)}`,
				field: prof.rangeEnd,
				rangeStartField: prof.rangeStart,
				span: 6,
			});
			widgets.push({
				id: makeId('w'),
				type: primaryBool ? 'progress' : 'metric',
				title: primaryBool ? formatPropertyTitle(primaryBool.desc.key) : space.name,
				field: primaryBool ? primaryBool.desc.key : 'file.name',
				aggregation: primaryBool ? undefined : 'count',
				span: 6,
			});
		}

		templates.push({
			id: 'cadence',
			icon: 'calendar-range',
			titleKey: 'tpl_cadence_title',
			descKey: 'tpl_cadence_desc',
			widgets,
			indexStrip: buildIndexStrip(),
			previewFields: collectPreviewFields(widgets),
		});
	}

	// ── 3. Catalog & Breakdown (Taxonomy & completeness · 4–6 widgets) ──────
	{
		const widgets: WidgetConfig[] = [];
		const progressTarget = primaryBool ?? primaryLow;
		if (progressTarget) {
			widgets.push({
				id: makeId('w'),
				type: 'progress',
				title: formatPropertyTitle(progressTarget.desc.key),
				field: progressTarget.desc.key,
				targetValue: progressTarget.desc.type === 'boolean' ? undefined : progressTarget.topValue,
				span: 6,
			});
		} else {
			widgets.push({
				id: makeId('w'),
				type: 'metric',
				title: space.name,
				field: 'file.name',
				aggregation: 'count',
				span: 6,
			});
		}

		const donutTarget = primaryLow ?? primaryMid;
		if (donutTarget) {
			widgets.push({
				id: makeId('w'),
				type: 'distribution',
				title: formatPropertyTitle(donutTarget.desc.key),
				field: donutTarget.desc.key,
				chartStyle: 'donut',
				topN: 6,
				span: 6,
			});
		} else {
			widgets.push({
				id: makeId('w'),
				type: 'coverage',
				title: 'Completeness',
				field: 'file.name',
				span: 6,
			});
		}

		if (primaryMid) {
			widgets.push({
				id: makeId('w'),
				type: 'distribution',
				title: formatPropertyTitle(primaryMid.desc.key),
				field: primaryMid.desc.key,
				chartStyle: 'bar-horizontal',
				topN: 8,
				span: 6,
			});
		}
		if (secondMid) {
			widgets.push({
				id: makeId('w'),
				type: 'treemap',
				title: formatPropertyTitle(secondMid.desc.key),
				field: secondMid.desc.key,
				topN: 10,
				span: 6,
			});
		} else if (primaryNum) {
			widgets.push({
				id: makeId('w'),
				type: 'histogram',
				title: formatPropertyTitle(primaryNum.desc.key),
				field: primaryNum.desc.key,
				span: 6,
			});
		} else {
			widgets.push({
				id: makeId('w'),
				type: 'coverage',
				title: 'Completeness',
				field: 'file.name',
				span: 6,
			});
		}

		templates.push({
			id: 'catalog',
			icon: 'pie-chart',
			titleKey: 'tpl_catalog_title',
			descKey: 'tpl_catalog_desc',
			widgets,
			indexStrip: buildIndexStrip(),
			previewFields: collectPreviewFields(widgets),
		});
	}

	// ── 4. Minimal Digest (Ultra-quiet broadsheet · 3–4 widgets) ────────────
	{
		const widgets: WidgetConfig[] = [
			{
				id: makeId('w'),
				type: 'metric',
				title: primaryNum ? formatPropertyTitle(primaryNum.desc.key) : space.name,
				field: primaryNum ? primaryNum.desc.key : 'file.name',
				aggregation: primaryNum ? 'avg' : 'count',
				span: 4,
			},
			primaryDate
				? {
					id: makeId('w'),
					type: 'heatmap',
					title: formatPropertyTitle(primaryDate),
					field: primaryDate,
					span: 8,
				}
				: primaryMid
				? {
					id: makeId('w'),
					type: 'treemap',
					title: formatPropertyTitle(primaryMid.desc.key),
					field: primaryMid.desc.key,
					topN: 8,
					span: 8,
				}
				: {
					id: makeId('w'),
					type: 'coverage',
					title: 'Completeness',
					field: 'file.name',
					span: 8,
				},
		];

		if (primaryMid) {
			widgets.push({
				id: makeId('w'),
				type: 'distribution',
				title: formatPropertyTitle(primaryMid.desc.key),
				field: primaryMid.desc.key,
				chartStyle: 'bar-horizontal',
				topN: 7,
				span: 6,
			});
			widgets.push({
				id: makeId('w'),
				type: secondMid ? 'distribution' : 'coverage',
				title: secondMid ? formatPropertyTitle(secondMid.desc.key) : 'Completeness',
				field: secondMid ? secondMid.desc.key : 'file.name',
				chartStyle: secondMid ? 'donut' : undefined,
				span: 6,
			});
		}

		templates.push({
			id: 'minimal',
			icon: 'minimize-2',
			titleKey: 'tpl_minimal_title',
			descKey: 'tpl_minimal_desc',
			widgets,
			indexStrip: [],
			previewFields: collectPreviewFields(widgets),
		});
	}

	return templates;
}
