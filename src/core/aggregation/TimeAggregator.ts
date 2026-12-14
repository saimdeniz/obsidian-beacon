import type { ActivityMeasureMode, ActivityResolution, VaultRecord } from '../../types';
import {
	daysBetweenInclusive,
	extractDate,
	formatDateUTC,
	getISOWeek,
	getIsoWeekdayIndex,
	toNumber,
} from '../DateUtils';
import { FormulaEngine } from '../FormulaEngine';
import { isValueEmpty } from '../QueryEngine';

export interface ActivitySeriesResult {
	labels: string[];
	totals: number[];
	counts?: number[];
	stacks: { key: string; values: number[] }[];
	peakLabel: string;
	peakValue: number;
	low?: { label: string; value: number } | null;
	average: number;
	overallAvg?: number;
	total: number;
	recordCount?: number;
	missingCount: number;
}

export interface ActivitySeriesOptions {
	targetYear?: number;
	stackByField?: string;
	formulas?: Record<string, string>;
	measureMode?: ActivityMeasureMode;
	measureField?: string;
}

export interface HeatmapResult {
	daily: Record<string, number>;
	total: number;
	max: number;
	activeDays: number;
	longestStreak: number;
}

function round2(n: number): number {
	return Math.round(n * 100) / 100;
}

function extractActivityDate(raw: unknown, resolution: ActivityResolution): Date | null {
	const d = extractDate(raw);
	if (d) return d;
	if (resolution === 'yearly') {
		if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 1800 && raw <= 2150) {
			return new Date(Date.UTC(raw, 0, 1));
		}
		if (typeof raw === 'string') {
			const trimmed = raw.trim();
			if (/^\d{4}$/.test(trimmed)) {
				const yr = Number(trimmed);
				if (yr >= 1800 && yr <= 2150) {
					return new Date(Date.UTC(yr, 0, 1));
				}
			}
		}
	}
	return null;
}

/**
 * Time-series activity (monthly / weekly / yearly) supporting:
 * - Y-axis measure modes: Count, Average, Sum (with optional numeric measureField)
 * - Optional Stack By secondary property (accumulates count or sum; disabled for avg)
 * - Optional 4-digit numeric/string year fields in Yearly resolution
 */
export function activitySeries(
	records: VaultRecord[],
	dateField: string,
	resolution: ActivityResolution,
	monthLabels: readonly string[],
	options?: ActivitySeriesOptions,
): ActivitySeriesResult {
	const formulas = options?.formulas;
	const rawMode = options?.measureMode ?? 'count';
	const hasMeasureField = Boolean(options?.measureField);
	const mode: ActivityMeasureMode = (rawMode === 'avg' || rawMode === 'sum') && hasMeasureField
		? rawMode
		: 'count';
	const measureField = mode === 'count' ? undefined : options?.measureField;
	// Averages do not stack linearly; disable stacking for 'avg'
	const stackBy = mode === 'avg' ? undefined : options?.stackByField;

	let missingCount = 0;
	let grandSum = 0;
	let grandCount = 0;

	const bucketSum = new Map<string, number>();
	const bucketCount = new Map<string, number>();
	const stackMaps = new Map<string, Map<string, number>>();
	const allStackKeys = new Set<string>();

	const addPoint = (bucketKey: string, delta: number, stackKey: string | null) => {
		bucketSum.set(bucketKey, (bucketSum.get(bucketKey) ?? 0) + delta);
		bucketCount.set(bucketKey, (bucketCount.get(bucketKey) ?? 0) + 1);
		grandSum += delta;
		grandCount += 1;
		if (stackKey) {
			allStackKeys.add(stackKey);
			let sm = stackMaps.get(stackKey);
			if (!sm) { sm = new Map(); stackMaps.set(stackKey, sm); }
			sm.set(bucketKey, (sm.get(bucketKey) ?? 0) + delta);
		}
	};

	const yearSet = new Set<number>();
	for (const r of records) {
		const d = extractActivityDate(FormulaEngine.getRecordValue(r, dateField, formulas), resolution);
		if (!d) { missingCount++; continue; }
		const yr = d.getUTCFullYear();

		if (resolution !== 'yearly' && options?.targetYear && yr !== options.targetYear) continue;

		let delta = 1;
		if (measureField) {
			const val = toNumber(FormulaEngine.getRecordValue(r, measureField, formulas), NaN);
			if (!Number.isFinite(val)) {
				missingCount++;
				continue;
			}
			delta = val;
		}

		yearSet.add(yr);

		let stackVal: string | null = null;
		if (stackBy) {
			const rawS = FormulaEngine.getRecordValue(r, stackBy, formulas);
			stackVal = isValueEmpty(rawS) ? 'Other' : (Array.isArray(rawS) ? String(rawS[0]) : String(rawS));
		}

		if (resolution === 'monthly') {
			addPoint(String(d.getUTCMonth()), delta, stackVal);
		} else if (resolution === 'weekly') {
			addPoint(String(getISOWeek(d)), delta, stackVal);
		} else {
			addPoint(String(yr), delta, stackVal);
		}
	}

	let keys: string[];
	let labels: string[];
	if (resolution === 'monthly') {
		keys = Array.from({ length: 12 }, (_, i) => String(i));
		labels = [...monthLabels];
	} else if (resolution === 'weekly') {
		keys = Array.from({ length: 53 }, (_, i) => String(i + 1));
		labels = keys.map(k => `W${k.padStart(2, '0')}`);
	} else {
		const years = [...yearSet].sort((a, b) => a - b);
		keys = years.map(String);
		labels = keys;
	}

	const counts = keys.map(k => bucketCount.get(k) ?? 0);
	const totals = keys.map((k, idx) => {
		const cnt = counts[idx];
		if (mode === 'count') return cnt;
		const sum = bucketSum.get(k) ?? 0;
		if (mode === 'sum') return round2(sum);
		return cnt > 0 ? round2(sum / cnt) : 0;
	});

	const stacks = stackBy
		? [...allStackKeys].slice(0, 5).map(sk => ({
			key: sk,
			values: keys.map(k => {
				const raw = stackMaps.get(sk)?.get(k) ?? 0;
				return mode === 'count' ? raw : round2(raw);
			}),
		}))
		: [];

	let peakIdx = -1;
	let lowIdx = -1;
	for (let i = 0; i < totals.length; i++) {
		if (counts[i] <= 0 && totals[i] <= 0) continue;
		if (peakIdx === -1 || totals[i] > totals[peakIdx]) peakIdx = i;
		if (totals[i] > 0 && (lowIdx === -1 || totals[i] < totals[lowIdx])) lowIdx = i;
	}

	const overallAvg = grandCount > 0 ? round2(grandSum / grandCount) : 0;
	const total = mode === 'count' ? grandCount : round2(grandSum);
	const nonEmpty = counts.filter(c => c > 0).length;
	const periodAvg = mode === 'count'
		? (nonEmpty ? Math.round((total / nonEmpty) * 10) / 10 : 0)
		: mode === 'sum'
		? (nonEmpty ? round2(total / nonEmpty) : 0)
		: overallAvg;

	return {
		labels,
		totals,
		counts,
		stacks,
		peakLabel: peakIdx >= 0 ? (labels[peakIdx] ?? '—') : '—',
		peakValue: peakIdx >= 0 ? (totals[peakIdx] ?? 0) : 0,
		low: lowIdx >= 0 ? { label: labels[lowIdx] ?? '—', value: totals[lowIdx] ?? 0 } : null,
		average: periodAvg,
		overallAvg,
		total,
		recordCount: grandCount,
		missingCount,
	};
}

/** Mon–Sun weekday distribution from any date property, with optional Stack By. */
export function weekdaySeries(
	records: VaultRecord[],
	dateField: string,
	dayLabels: readonly string[],
	options?: { stackByField?: string; formulas?: Record<string, string> },
): ActivitySeriesResult {
	const formulas = options?.formulas;
	const stackBy = options?.stackByField;
	const totals = new Array<number>(7).fill(0);
	const stackCounts = new Map<string, number[]>();
	let missingCount = 0;

	for (const r of records) {
		const d = extractDate(FormulaEngine.getRecordValue(r, dateField, formulas));
		if (!d) { missingCount++; continue; }
		const wd = getIsoWeekdayIndex(d);
		totals[wd]++;

		if (stackBy) {
			const rawS = FormulaEngine.getRecordValue(r, stackBy, formulas);
			const sk = isValueEmpty(rawS) ? 'Other' : (Array.isArray(rawS) ? String(rawS[0]) : String(rawS));
			let arr = stackCounts.get(sk);
			if (!arr) { arr = new Array<number>(7).fill(0); stackCounts.set(sk, arr); }
			arr[wd]++;
		}
	}

	let peakIdx = 0;
	for (let i = 1; i < 7; i++) if (totals[i] > totals[peakIdx]) peakIdx = i;
	const total = totals.reduce((a, b) => a + b, 0);

	return {
		labels: [...dayLabels],
		totals,
		stacks: [...stackCounts.entries()].slice(0, 5).map(([key, values]) => ({ key, values })),
		peakLabel: dayLabels[peakIdx] ?? '—',
		peakValue: totals[peakIdx] ?? 0,
		average: Math.round((total / 7) * 10) / 10,
		total,
		missingCount,
	};
}

/** Daily heatmap matrix + active day count + longest streak. */
export function heatmap(
	records: VaultRecord[],
	dateField: string,
	targetYear: number,
	options?: {
		weightField?: string;
		rangeStartField?: string;
		spreadDateRange?: boolean;
		formulas?: Record<string, string>;
	},
): HeatmapResult {
	const daily: Record<string, number> = {};
	const formulas = options?.formulas;
	const weightField = options?.weightField;
	const yearStart = Date.UTC(targetYear, 0, 1);
	const yearEnd = Date.UTC(targetYear, 11, 31);

	for (const r of records) {
		const val = weightField
			? toNumber(FormulaEngine.getRecordValue(r, weightField, formulas), 0)
			: 1;
		if (val <= 0) continue;

		if (options?.spreadDateRange && options?.rangeStartField) {
			const dStart = extractDate(FormulaEngine.getRecordValue(r, options.rangeStartField, formulas));
			const dEnd = extractDate(FormulaEngine.getRecordValue(r, dateField, formulas));
			if (dStart && dEnd) {
				const sTime = Math.min(dStart.getTime(), dEnd.getTime());
				const eTime = Math.max(dStart.getTime(), dEnd.getTime());
				const totalDays = daysBetweenInclusive(dStart, dEnd);
				const dailyVal = weightField ? val / totalDays : 1;
				const ovStart = Math.max(sTime, yearStart);
				const ovEnd = Math.min(eTime, yearEnd);
				let guard = 0;
				for (let t = ovStart; t <= ovEnd && ++guard <= 370; t += 86400000) {
					const k = formatDateUTC(new Date(t));
					daily[k] = (daily[k] ?? 0) + dailyVal;
				}
				continue;
			}
		}

		const d = extractDate(FormulaEngine.getRecordValue(r, dateField, formulas));
		if (!d || d.getUTCFullYear() !== targetYear) continue;
		const k = formatDateUTC(d);
		daily[k] = (daily[k] ?? 0) + val;
	}

	let total = 0;
	let max = 0;
	let activeDays = 0;
	let longestStreak = 0;
	let curStreak = 0;

	for (let t = yearStart; t <= yearEnd; t += 86400000) {
		const k = formatDateUTC(new Date(t));
		const v = daily[k] ? Math.round(daily[k] * 100) / 100 : 0;
		if (v > 0) {
			daily[k] = v;
			total += v;
			activeDays++;
			if (v > max) max = v;
			curStreak++;
			if (curStreak > longestStreak) longestStreak = curStreak;
		} else {
			curStreak = 0;
		}
	}

	return {
		daily,
		total: Math.round(total * 100) / 100,
		max,
		activeDays,
		longestStreak,
	};
}

// --- Streaks & ISO week date ranges -----------------------------------------

export interface DateStreakResult {
	currentStreak: number;
	currentStart: string | null;
	currentEnd: string | null;
	longestStreak: number;
	longestStart: string | null;
	longestEnd: string | null;
	activeDays: number;
	avgStreak: number;
	totalRuns: number;
	missingCount: number;
	last30Days: { iso: string; count: number }[];
	last30HitRate: number;
}

const DAY_MS = 86_400_000;

function utcDayNumber(d: Date): number {
	return Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / DAY_MS);
}

function isoFromDayNum(dayNum: number): string {
	return formatDateUTC(new Date(dayNum * DAY_MS));
}

/**
 * Computes exact Monday–Sunday UTC ISO date bounds (`YYYY-MM-DD`) for an ISO week (1..53) in `year`.
 */
export function isoWeekDateRange(year: number, week1Based: number): { start: string; end: string } {
	const jan4 = new Date(Date.UTC(year, 0, 4));
	const jan4Dow = jan4.getUTCDay() || 7; // Mon=1..Sun=7
	const week1MonMs = jan4.getTime() - (jan4Dow - 1) * DAY_MS;
	const startMs = week1MonMs + (Math.max(1, week1Based) - 1) * 7 * DAY_MS;
	const endMs = startMs + 6 * DAY_MS;
	return {
		start: formatDateUTC(new Date(startMs)),
		end: formatDateUTC(new Date(endMs)),
	};
}

/**
 * Consecutive-day streaks over ANY date property (unique UTC days across all records).
 * - longestStreak: longest run of consecutive active days + exact start/end ISO range.
 * - currentStreak: run ending today, or yesterday when today has no entry yet (grace day).
 * - last30Days: rolling 30-day daily entry counts ending on `today`.
 */
export function computeDateStreaks(
	records: VaultRecord[],
	field: string,
	today: Date = new Date(),
	formulas?: Record<string, string>,
): DateStreakResult {
	const dayCounts = new Map<number, number>();
	let missingCount = 0;

	for (const r of records) {
		const d = extractDate(FormulaEngine.getRecordValue(r, field, formulas));
		if (!d) {
			missingCount++;
			continue;
		}
		const num = utcDayNumber(d);
		dayCounts.set(num, (dayCounts.get(num) ?? 0) + 1);
	}

	const todayNum = utcDayNumber(today);
	const last30Days: { iso: string; count: number }[] = [];
	let last30Active = 0;
	for (let offset = 29; offset >= 0; offset--) {
		const dn = todayNum - offset;
		const c = dayCounts.get(dn) ?? 0;
		if (c > 0) last30Active++;
		last30Days.push({ iso: isoFromDayNum(dn), count: c });
	}
	const last30HitRate = Math.round((last30Active / 30) * 100);

	if (!dayCounts.size) {
		return {
			currentStreak: 0,
			currentStart: null,
			currentEnd: null,
			longestStreak: 0,
			longestStart: null,
			longestEnd: null,
			activeDays: 0,
			avgStreak: 0,
			totalRuns: 0,
			missingCount,
			last30Days,
			last30HitRate: 0,
		};
	}

	const sorted = [...dayCounts.keys()].sort((a, b) => a - b);
	let longest = 1;
	let longestStartNum = sorted[0];
	let longestEndNum = sorted[0];
	let runStartNum = sorted[0];
	let run = 1;
	let totalRuns = 1;

	for (let i = 1; i < sorted.length; i++) {
		if (sorted[i] === sorted[i - 1] + 1) {
			run++;
		} else {
			totalRuns++;
			run = 1;
			runStartNum = sorted[i];
		}
		if (run > longest || (run === longest && sorted[i] > longestEndNum)) {
			longest = run;
			longestStartNum = runStartNum;
			longestEndNum = sorted[i];
		}
	}

	const startCursor = dayCounts.has(todayNum) ? todayNum : (dayCounts.has(todayNum - 1) ? todayNum - 1 : -1);
	let current = 0;
	let currentStartNum = startCursor;
	const currentEndNum = startCursor;
	if (startCursor >= 0) {
		let cursor = startCursor;
		while (dayCounts.has(cursor)) {
			current++;
			currentStartNum = cursor;
			cursor--;
		}
	}

	return {
		currentStreak: current,
		currentStart: current > 0 ? isoFromDayNum(currentStartNum) : null,
		currentEnd: current > 0 ? isoFromDayNum(currentEndNum) : null,
		longestStreak: longest,
		longestStart: isoFromDayNum(longestStartNum),
		longestEnd: isoFromDayNum(longestEndNum),
		activeDays: sorted.length,
		avgStreak: Math.round((sorted.length / totalRuns) * 10) / 10,
		totalRuns,
		missingCount,
		last30Days,
		last30HitRate,
	};
}
