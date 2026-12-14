import type { VaultRecord } from '../../types';
import { extractDate, isStrictDateString } from '../DateUtils';
import { FormulaEngine } from '../FormulaEngine';
import { isValueEmpty } from '../QueryEngine';

export type BivariateValueGetter = (r: VaultRecord, f: string) => unknown;

const defaultGetVal: BivariateValueGetter = (r, f) => FormulaEngine.getRecordValue(r, f);

const OTHER_LABEL = 'Other';
const KEY_SEP = '\u0000';

// ─── Crosstab ───────────────────────────────────────────────────────────────

export interface CrosstabCell {
	row: string;
	col: string;
	count: number;
	/** Percentage (0..100) of the grand `total`. */
	pct: number;
}

export interface CrosstabResult {
	rows: string[];
	cols: string[];
	/** Cell counts keyed by `crosstabKey(row, col)`. */
	matrix: Map<string, number>;
	rowTotals: Map<string, number>;
	colTotals: Map<string, number>;
	maxCell: number;
	total: number;
	/** True when row labels are 4-digit years derived from a date field. */
	rowIsYear: boolean;
	/** True when column labels are 4-digit years derived from a date field. */
	colIsYear: boolean;
	/** Records dropped because the row or column value was empty / unparseable as a date. */
	missingCount: number;
}

export interface CrosstabOptions {
	maxRows?: number;
	maxCols?: number;
	/** Treat row values as dates and bucket by year. Auto-detected from ISO date values when omitted. */
	rowIsDate?: boolean;
	/** Treat column values as dates and bucket by year. Auto-detected from ISO date values when omitted. */
	colIsDate?: boolean;
}

/** Stable matrix key for a `(row, col)` pair. */
export function crosstabKey(row: string, col: string): string {
	return `${row}${KEY_SEP}${col}`;
}

/** Flattens a crosstab matrix into cells (non-zero only) with percentage of grand total. */
export function crosstabCells(result: CrosstabResult): CrosstabCell[] {
	const cells: CrosstabCell[] = [];
	for (const row of result.rows) {
		for (const col of result.cols) {
			const count = result.matrix.get(crosstabKey(row, col)) ?? 0;
			if (count > 0) cells.push({ row, col, count, pct: result.total ? (count / result.total) * 100 : 0 });
		}
	}
	return cells;
}

function categoryValues(raw: unknown): string[] {
	if (isValueEmpty(raw)) return [];
	const arr = Array.isArray(raw) ? raw : [raw];
	const out: string[] = [];
	for (const v of arr) {
		const s = String(v ?? '').trim();
		if (s && !out.includes(s)) out.push(s);
	}
	return out;
}

function yearOf(raw: unknown): string | null {
	const d = extractDate(raw);
	if (d) return String(d.getUTCFullYear());
	const n = typeof raw === 'number' ? raw : (typeof raw === 'string' && /^\d{4}$/.test(raw.trim()) ? Number(raw.trim()) : NaN);
	if (Number.isInteger(n) && n >= 1800 && n <= 2150) return String(n);
	return null;
}

function looksLikeDate(raw: unknown): boolean {
	if (raw instanceof Date) return true;
	return typeof raw === 'string' && isStrictDateString(raw.trim()) && extractDate(raw) !== null;
}

function detectDateAxis(
	records: VaultRecord[],
	field: string,
	explicit: boolean | undefined,
	getVal: BivariateValueGetter,
): { raws: unknown[]; isYear: boolean } {
	const raws: unknown[] = new Array(records.length);
	if (explicit !== undefined) {
		for (let i = 0; i < records.length; i++) raws[i] = getVal(records[i], field);
		return { raws, isYear: explicit };
	}
	let seen = 0;
	let allDates = true;
	for (let i = 0; i < records.length; i++) {
		const raw = getVal(records[i], field);
		raws[i] = raw;
		if (isValueEmpty(raw)) continue;
		seen++;
		if (!looksLikeDate(raw)) allDates = false;
	}
	return { raws, isYear: seen > 0 && allDates };
}

/**
 * Row × column count matrix. Supports `category × category`, `category × year`,
 * `year × category`, and `year × year` (auto-bucketing ISO date fields on BOTH axes!).
 * Multi-value (list) cells count once per distinct item. Overflow categories fold into "Other";
 * for year axes only the most recent `maxRows` / `maxCols` years are kept.
 */
export function crosstabMatrix(
	records: VaultRecord[],
	rowField: string,
	colField: string,
	opts?: CrosstabOptions,
	getVal: BivariateValueGetter = defaultGetVal,
): CrosstabResult {
	const maxRows = Math.max(1, opts?.maxRows ?? 12);
	const maxCols = Math.max(1, opts?.maxCols ?? 12);

	const { raws: rowRaws, isYear: rowIsYear } = detectDateAxis(records, rowField, opts?.rowIsDate, getVal);
	const { raws: colRaws, isYear: colIsYear } = detectDateAxis(records, colField, opts?.colIsDate, getVal);

	let missingCount = 0;
	const pairs = new Map<string, { row: string; col: string; count: number }>();
	const addPair = (row: string, col: string) => {
		const k = crosstabKey(row, col);
		const e = pairs.get(k);
		if (e) e.count++;
		else pairs.set(k, { row, col, count: 1 });
	};

	for (let i = 0; i < records.length; i++) {
		let rowVals: string[];
		if (rowIsYear) {
			const y = yearOf(rowRaws[i]);
			rowVals = y ? [y] : [];
		} else {
			rowVals = categoryValues(rowRaws[i]);
		}

		let colVals: string[];
		if (colIsYear) {
			const y = yearOf(colRaws[i]);
			colVals = y ? [y] : [];
		} else {
			colVals = categoryValues(colRaws[i]);
		}

		if (!rowVals.length || !colVals.length) {
			missingCount++;
			continue;
		}
		for (const rv of rowVals) for (const cv of colVals) addPair(rv, cv);
	}

	const tally = (key: 'row' | 'col') => {
		const m = new Map<string, number>();
		for (const p of pairs.values()) m.set(p[key], (m.get(p[key]) ?? 0) + p.count);
		return m;
	};
	const rawRowTotals = tally('row');
	const rawColTotals = tally('col');

	const byFreq = (m: Map<string, number>) => [...m.entries()]
		.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
		.map(([k]) => k);

	// Rows: most recent years descending when date axis; otherwise top-N by frequency
	let rows: string[];
	let rowFold = false;
	if (rowIsYear) {
		rows = [...rawRowTotals.keys()].sort((a, b) => Number(b) - Number(a));
		if (rows.length > maxRows) rows = rows.slice(0, maxRows);
	} else {
		const rankedRows = byFreq(rawRowTotals);
		rowFold = rankedRows.length > maxRows;
		rows = rowFold
			? [...rankedRows.filter(r => r !== OTHER_LABEL).slice(0, maxRows - 1), OTHER_LABEL]
			: rankedRows;
	}
	const finalKeptRows = new Set(rows);

	// Columns: chronological years ascending when date axis; otherwise top-N by frequency
	let cols: string[];
	let colFold = false;
	if (colIsYear) {
		cols = [...rawColTotals.keys()].sort((a, b) => Number(a) - Number(b));
		if (cols.length > maxCols) cols = cols.slice(cols.length - maxCols);
	} else {
		const rankedCols = byFreq(rawColTotals);
		colFold = rankedCols.length > maxCols;
		cols = colFold
			? [...rankedCols.filter(c => c !== OTHER_LABEL).slice(0, maxCols - 1), OTHER_LABEL]
			: rankedCols;
	}
	const keptCols = new Set(cols);

	const matrix = new Map<string, number>();
	const rowTotals = new Map<string, number>();
	const colTotals = new Map<string, number>();
	let total = 0;
	for (const p of pairs.values()) {
		const row = finalKeptRows.has(p.row) ? p.row : (rowFold ? OTHER_LABEL : null);
		const col = keptCols.has(p.col) ? p.col : (colFold ? OTHER_LABEL : null);
		if (row === null || col === null) continue;
		const k = crosstabKey(row, col);
		matrix.set(k, (matrix.get(k) ?? 0) + p.count);
		rowTotals.set(row, (rowTotals.get(row) ?? 0) + p.count);
		colTotals.set(col, (colTotals.get(col) ?? 0) + p.count);
		total += p.count;
	}

	let maxCell = 0;
	for (const v of matrix.values()) if (v > maxCell) maxCell = v;

	return {
		rows: rows.filter(r => rowTotals.has(r)),
		cols: cols.filter(c => colTotals.has(c)),
		matrix,
		rowTotals,
		colTotals,
		maxCell,
		total,
		rowIsYear,
		colIsYear,
		missingCount,
	};
}
