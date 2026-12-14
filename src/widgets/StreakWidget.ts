import { computeDateStreaks } from '../core/aggregation/TimeAggregator';
import { heatmapLevelFor } from '../core/utils';
import { bindChartTooltip, createIcon } from '../ui/primitives';
import { formatLocaleNumber, t } from '../i18n';
import type { WidgetRenderContext } from './MetricWidgets';
import { renderWidgetSummaryStrip, shouldShowSummary } from './SummaryStrip';

function formatShortIsoRange(start: string | null, end: string | null): string {
	if (!start || !end) return '';
	if (start === end) return start;
	return `${start} – ${end}`;
}

/**
 * Dedicated Zero-Hardcoding Streak Widget (works on ANY date property):
 * - Hero Current Streak & Longest Streak cards with exact date-range Library drilldown
 * - 30-day rolling consistency pulse strip with per-day tooltip & click drilldown
 * - Optional multi-hue editorial summary strip (Active Days · 30d Hit Rate · Avg Streak · Total Runs)
 */
export function renderStreakWidget(ctx: WidgetRenderContext): number {
	const { container, config, records, space, onDrillRules, onDrillFilter } = ctx;
	const field = config.field;
	const data = computeDateStreaks(records, field, new Date(), space.formulas);

	if (data.activeDays === 0) {
		container.createDiv({ text: t('empty_chart_data'), cls: 'bc-widget-empty' });
		return data.missingCount;
	}

	const canDrill = Boolean(onDrillRules || onDrillFilter);
	const drillRange = (start: string | null, end: string | null, label: string) => {
		if (!start || !end || !canDrill) return;
		if (onDrillRules) {
			if (start === end) {
				onDrillRules({
					rules: [{ id: 'st-day', property: field, operator: 'contains', value: start }],
					label,
				});
			} else {
				onDrillRules({
					rules: [
						{ id: 'st-start', property: field, operator: 'gte', value: start },
						{ id: 'st-end', property: field, operator: 'lte', value: end },
					],
					label,
				});
			}
		} else {
			onDrillFilter?.(field, start, false, 'contains');
		}
	};

	const body = container.createDiv('bc-streak-body');
	const heroRow = body.createDiv('bc-streak-hero-row');

	// 1. Current Streak Card
	const curDrillable = canDrill && data.currentStreak > 0 && Boolean(data.currentStart && data.currentEnd);
	const curCard = heroRow.createEl(curDrillable ? 'button' : 'div', {
		cls: `bc-streak-stat${curDrillable ? ' is-clickable' : ''}`,
		...(curDrillable ? { attr: { type: 'button' } } : {}),
	});
	curCard.style.setProperty('--st-accent', 'var(--bc-s1)');
	const curTop = curCard.createDiv('bc-streak-stat-top');
	curTop.createSpan({ text: t('streak_current') });
	createIcon(curTop, 'flame', 13, 'bc-streak-ico');
	const curVal = curCard.createDiv('bc-streak-stat-val bc-display');
	curVal.createSpan({ text: formatLocaleNumber(data.currentStreak), cls: 'bc-streak-num' });
	curVal.createSpan({ text: t('streak_days_unit'), cls: 'bc-streak-unit bc-mono' });
	const curRange = curCard.createDiv('bc-streak-stat-range bc-mono');
	curRange.createSpan({
		text: data.currentStreak > 0
			? formatShortIsoRange(data.currentStart, data.currentEnd)
			: t('streak_no_active'),
	});
	if (curDrillable) {
		curRange.createSpan({ text: t('ix_filter_hint'), cls: 'bc-streak-hint' });
		curCard.addEventListener('click', (e) => {
			e.stopPropagation();
			drillRange(data.currentStart, data.currentEnd, `${t('streak_current')} · ${field}`);
		});
	}

	// 2. Longest Streak Card
	const longDrillable = canDrill && data.longestStreak > 0 && Boolean(data.longestStart && data.longestEnd);
	const longCard = heroRow.createEl(longDrillable ? 'button' : 'div', {
		cls: `bc-streak-stat${longDrillable ? ' is-clickable' : ''}`,
		...(longDrillable ? { attr: { type: 'button' } } : {}),
	});
	longCard.style.setProperty('--st-accent', 'var(--bc-s4)');
	const longTop = longCard.createDiv('bc-streak-stat-top');
	longTop.createSpan({ text: t('streak_longest') });
	createIcon(longTop, 'trophy', 13, 'bc-streak-ico');
	const longVal = longCard.createDiv('bc-streak-stat-val bc-display');
	longVal.createSpan({ text: formatLocaleNumber(data.longestStreak), cls: 'bc-streak-num' });
	longVal.createSpan({ text: t('streak_days_unit'), cls: 'bc-streak-unit bc-mono' });
	const longRange = longCard.createDiv('bc-streak-stat-range bc-mono');
	longRange.createSpan({ text: formatShortIsoRange(data.longestStart, data.longestEnd) });
	if (longDrillable) {
		longRange.createSpan({ text: t('ix_filter_hint'), cls: 'bc-streak-hint' });
		longCard.addEventListener('click', (e) => {
			e.stopPropagation();
			drillRange(data.longestStart, data.longestEnd, `${t('streak_longest')} · ${field}`);
		});
	}

	// 3. Last 30 Days Consistency Strip
	const ribbonWrap = body.createDiv('bc-streak-ribbon-wrap');
	const ribbonHead = ribbonWrap.createDiv('bc-streak-ribbon-head bc-mono');
	ribbonHead.createSpan({ text: t('streak_last30') });
	const firstIso = data.last30Days[0]?.iso ?? '';
	const lastIso = data.last30Days[data.last30Days.length - 1]?.iso ?? '';
	if (firstIso && lastIso) {
		ribbonHead.createSpan({ text: `${firstIso} → ${lastIso}` });
	}

	const cellsHost = ribbonWrap.createDiv('bc-streak-cells');
	let maxDay = 1;
	for (const d of data.last30Days) if (d.count > maxDay) maxDay = d.count;

	data.last30Days.forEach((day, idx) => {
		const lv = heatmapLevelFor(day.count, maxDay);
		const isToday = idx === data.last30Days.length - 1;
		const cell = cellsHost.createEl('button', {
			type: 'button',
			cls: `bc-streak-day is-lv-${lv}${isToday ? ' is-today' : ''}`,
			attr: { 'aria-label': `${day.iso}: ${day.count}` },
		});
		if (day.count > 0 && canDrill) {
			cell.addEventListener('click', (e) => {
				e.stopPropagation();
				drillRange(day.iso, day.iso, `${day.iso} · ${field}`);
			});
		} else {
			cell.classList.add('bc-s-109');
		}
		bindChartTooltip(cell, {
			title: day.iso,
			value: t('notes_count', { count: day.count }),
			hint: day.count > 0 && canDrill ? t('chart_click_filter') : undefined,
		});
	});

	// 4. Optional Editorial Summary Strip
	if (shouldShowSummary(config)) {
		renderWidgetSummaryStrip(container, [
			{ label: t('streak_active_days'), value: formatLocaleNumber(data.activeDays), hue: 1 },
			{ label: t('streak_hit_rate'), value: `${data.last30HitRate}%`, hue: 2 },
			{ label: t('streak_avg_run'), value: `${formatLocaleNumber(data.avgStreak)}${t('unit_day_short')}`, hue: 3 },
			{ label: t('streak_total_runs'), value: formatLocaleNumber(data.totalRuns), hue: 4 },
		]);
	}

	return data.missingCount;
}
