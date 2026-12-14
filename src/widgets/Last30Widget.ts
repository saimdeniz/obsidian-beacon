import type { SpaceConfig, VaultRecord } from '../types';
import { extractDate, formatDateUTC } from '../core/DateUtils';
import { FormulaEngine } from '../core/FormulaEngine';
import { distribution } from '../core/aggregation/CategoryAggregator';
import { bindChartTooltip } from '../ui/primitives';
import { t, tList } from '../i18n';
import type { WidgetRenderContext } from './MetricWidgets';

export interface Last30RenderOptions {
	container: HTMLElement;
	records: VaultRecord[];
	space: SpaceConfig;
	dateField: string;
	categoryField?: string;
	onDrillDate?: (iso: string) => void;
	onDrillCategory?: (field: string, value: string, startIso: string, endIso: string) => void;
}

const HUE_VARS = [
	'var(--bc-hue-1)',
	'var(--bc-hue-2)',
	'var(--bc-hue-3)',
	'var(--bc-hue-4)',
	'var(--bc-hue-5)',
	'var(--bc-hue-6)',
];

/**
 * Trakt-inspired Rich "Last 30 Days" Activity Pulse (Zero Hardcoding):
 * - 4 color-coded header micro-stats (Entries · Active Days · Peak Day · Per Week)
 * - 30-day multi-hue intensity bar chart (clickable per day)
 * - Optional proportional Category Breakdown ribbon of those 30 days
 */
export function renderLast30DaysPulse(opts: Last30RenderOptions): number {
	const { container, records, space, dateField, categoryField, onDrillDate, onDrillCategory } = opts;

	const now = new Date();
	const todayMidnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
	const counts = new Array<number>(30).fill(0);
	const isos: string[] = [];
	const labels: string[] = [];
	const monthsShort = tList('months_short');

	for (let i = 0; i < 30; i++) {
		const d = new Date(todayMidnight - (29 - i) * 86400000);
		isos.push(formatDateUTC(d));
		labels.push(`${monthsShort[d.getUTCMonth()]} ${d.getUTCDate()}`);
	}

	const matchedRecords: VaultRecord[] = [];
	let missingCount = 0;

	for (const r of records) {
		const d = extractDate(FormulaEngine.getRecordValue(r, dateField, space.formulas));
		if (!d) { missingCount++; continue; }
		const diff = Math.floor((todayMidnight - d.getTime()) / 86400000);
		if (diff >= 0 && diff < 30) {
			counts[29 - diff]++;
			matchedRecords.push(r);
		}
	}

	const total = matchedRecords.length;
	let activeDays = 0;
	let peakCount = 0;
	let peakLabel = '—';
	for (let i = 0; i < 30; i++) {
		if (counts[i] > 0) activeDays++;
		if (counts[i] > peakCount) {
			peakCount = counts[i];
			peakLabel = labels[i];
		}
	}

	const wrap = container.createDiv('bc-l30-wrap');

	// 1. 4 Color-Accented Micro-Stats Strip
	const kpis = wrap.createDiv('bc-l30-kpis');
	const addKpi = (lbl: string, val: string, sub: string, hue: number) => {
		const c = kpis.createDiv(`bc-l30-kpi bc-hue-top-${hue}`);
		c.createDiv({ text: lbl, cls: 'bc-l30-kpi-lbl bc-mono' });
		c.createDiv({ text: val, cls: 'bc-l30-kpi-val bc-display' });
		c.createDiv({ text: sub, cls: 'bc-l30-kpi-sub bc-mono' });
	};
	addKpi(t('l30_entries'), String(total), dateField, 1);
	addKpi(t('l30_active_days'), `${activeDays} / 30`, `${Math.round((activeDays / 30) * 100)}%`, 2);
	addKpi(t('l30_peak_day'), peakCount > 0 ? String(peakCount) : '—', peakLabel, 3);
	addKpi(t('l30_weekly_avg'), (total / (30 / 7)).toFixed(1), t('l30_7d_sub'), 4);

	if (total === 0) {
		wrap.createDiv({ text: t('l30_empty'), cls: 'bc-widget-empty' });
		return missingCount;
	}

	// 2. 30-Day Multi-Hue Bar Chart
	const maxC = Math.max(1, peakCount);
	const chart = wrap.createDiv('bc-l30-bars');
	for (let i = 0; i < 30; i++) {
		const cnt = counts[i];
		const btn = chart.createEl('button', {
			type: 'button',
			cls: 'bc-l30-col',
		});
		const canDrillDay = cnt > 0 && Boolean(onDrillDate);
		btn.disabled = !canDrillDay;
		if (canDrillDay && onDrillDate) {
			btn.onclick = () => onDrillDate(isos[i]);
		}

		const fill = btn.createDiv('bc-l30-fill');
		if (cnt > 0) {
			fill.style.height = `${Math.max(12, Math.round((cnt / maxC) * 100))}%`;
			const ratio = cnt / maxC;
			fill.dataset.level = ratio >= 0.85 ? 'peak' : ratio >= 0.5 ? 'high' : 'base';
		} else {
			fill.classList.add('bc-h-2px');
		}

		bindChartTooltip(btn, {
			title: `${labels[i]} (${isos[i]})`,
			value: String(cnt),
			hint: canDrillDay ? t('chart_click_filter') : undefined,
		});
	}

	const axis = wrap.createDiv('bc-l30-axis bc-mono');
	axis.createSpan({ text: labels[0] });
	axis.createSpan({ text: labels[14] });
	axis.createSpan({ text: labels[29] });

	// 3. Optional Proportional Category Breakdown Ribbon of Last 30 Days
	if (categoryField) {
		const dist = distribution(matchedRecords, categoryField, { topN: 6, formulas: space.formulas });
		if (dist.entries.length > 0) {
			const startIso = isos[0];
			const endIso = isos[29];
			const ribWrap = wrap.createDiv('bc-l30-ribbon');
			const bar = ribWrap.createDiv('bc-ribbon-bar');
			const sumTop = dist.entries.reduce((s, e) => s + e.value, 0) || 1;

			const segEls: HTMLElement[] = [];
			const cellEls: HTMLElement[] = [];

			const setRibbonHighlight = (activeIdx: number | null) => {
				for (let i = 0; i < segEls.length; i++) {
					const isActive = activeIdx === i;
					const isDimmed = activeIdx !== null && activeIdx !== i;
					segEls[i].classList.toggle('is-active', isActive);
					segEls[i].classList.toggle('is-dimmed', isDimmed);
					if (cellEls[i]) {
						cellEls[i].classList.toggle('is-active', isActive);
						cellEls[i].classList.toggle('is-dimmed', isDimmed);
					}
				}
			};

			dist.entries.forEach((e, idx) => {
				const seg = bar.createDiv('bc-ribbon-seg');
				seg.style.width = `${(e.value / sumTop) * 100}%`;
				seg.style.background = HUE_VARS[idx % HUE_VARS.length];
				if (onDrillCategory) seg.onclick = () => onDrillCategory(categoryField, e.label, startIso, endIso);
				else seg.classList.add('bc-cursor-default');
				seg.addEventListener('mouseenter', () => setRibbonHighlight(idx));
				seg.addEventListener('mouseleave', () => setRibbonHighlight(null));
				bindChartTooltip(seg, {
					title: e.label,
					value: String(e.value),
					sub: `${Math.round(e.percent)}%`,
					hint: onDrillCategory ? t('chart_click_filter') : undefined,
				});
				segEls.push(seg);
			});

			const leg = ribWrap.createDiv('bc-ribbon-legend');
			dist.entries.forEach((e, idx) => {
				const cell = leg.createEl('button', { type: 'button', cls: 'bc-ribbon-cell' });
				const l = cell.createDiv({ text: e.label, cls: 'bc-mono bc-ribbon-lbl' });
				l.style.color = HUE_VARS[idx % HUE_VARS.length];
				cell.createDiv({ text: `${Math.round(e.percent)}%`, cls: 'bc-display bc-ribbon-pct' });
				cell.createDiv({ text: `${e.value}`, cls: 'bc-mono bc-ribbon-cnt' });
				if (onDrillCategory) cell.onclick = () => onDrillCategory(categoryField, e.label, startIso, endIso);
				else cell.classList.add('bc-cursor-default');
				cell.addEventListener('mouseenter', () => setRibbonHighlight(idx));
				cell.addEventListener('mouseleave', () => setRibbonHighlight(null));
				bindChartTooltip(cell, {
					title: e.label,
					value: String(e.value),
					sub: `${Math.round(e.percent)}%`,
					hint: onDrillCategory ? t('chart_click_filter') : undefined,
				});
				cellEls.push(cell);
			});
		}
	}

	return missingCount;
}

/** Stats Widget renderer for `last_30_days`. */
export function renderLast30Widget(ctx: WidgetRenderContext): number {
	const { container, config, records, space, onDrillFilter, onDrillRules } = ctx;
	return renderLast30DaysPulse({
		container,
		records,
		space,
		dateField: config.field,
		categoryField: config.stackByField || space.profileCategoryField,
		onDrillDate: onDrillFilter ? (iso) => onDrillFilter(config.field, iso, false, 'is') : undefined,
		onDrillCategory: (onDrillRules || onDrillFilter)
			? (f, v, startIso, endIso) => {
				if (onDrillRules) {
					onDrillRules({
						rules: [
							{ id: 'l30-start', property: config.field, operator: 'gte', value: startIso },
							{ id: 'l30-end', property: config.field, operator: 'lte', value: endIso },
							{ id: 'l30-cat', property: f, operator: 'is', value: v },
						],
						label: `${t('home_last_30')} · ${f}: ${v}`,
					});
				} else if (onDrillFilter) {
					onDrillFilter(f, v, false, 'is');
				}
			}
			: undefined,
	});
}
