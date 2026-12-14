import type { DistributionChartStyle } from '../types';
import { aggregateDiscreteScores, type DiscreteScoreResult } from '../core/aggregation/ScoreAggregator';
import { bindChartTooltip } from '../ui/primitives';
import { t } from '../i18n';
import type { WidgetRenderContext } from './MetricWidgets';
import { renderWidgetSummaryStrip, shouldShowSummary } from './SummaryStrip';
import { renderEditorialDonut } from './EditorialDonut';

export interface ScoreChartRenderOptions {
	container: HTMLElement;
	res: DiscreteScoreResult;
	field: string;
	scaleMax?: number;
	chartStyle?: DistributionChartStyle;
	showSummary?: boolean;
	onClickBucket?: (value: number, rangeEnd?: number) => void;
}

function resolveBucketColor(idx: number, totalCols: number, isPeak: boolean): string {
	if (isPeak) return 'var(--bc-accent)';
	const pos = idx / Math.max(1, totalCols);
	if (pos < 0.28) return 'var(--bc-hue-5)';
	if (pos < 0.56) return 'var(--bc-hue-1)';
	if (pos < 0.82) return 'var(--bc-hue-2)';
	return 'var(--bc-hue-3)';
}

/**
 * Reusable Discrete Numeric / Score Distribution chart:
 * - Supports all 4 visual modes: V-Bar (`bar-vertical`), H-Bar (`bar-horizontal`), Donut (`donut`), and Pills (`pills`)
 * - Clean framed 4-column editorial summary strip (zero floating double lines)
 */
export function renderDiscreteScoreChart(opts: ScoreChartRenderOptions): void {
	const { container, res, onClickBucket } = opts;
	const style: DistributionChartStyle = opts.chartStyle ?? 'bar-vertical';

	if (!res.total || !res.buckets.length) {
		container.createDiv({ text: t('empty_chart_data'), cls: 'bc-widget-empty' });
		return;
	}

	const maxCount = Math.max(1, ...res.buckets.map(b => b.count));
	const totalCols = Math.max(1, res.buckets.length - 1);
	const wrap = container.createDiv('bc-score-dist');

	if (style === 'pills') {
		const cloud = wrap.createDiv('bc-tag-cloud bc-scroll');
		res.buckets.forEach((b) => {
			if (b.count === 0) return;
			const isPeak = res.modeValue !== null && b.value === res.modeValue;
			const pill = cloud.createEl('button', { type: 'button', cls: 'bc-tag-pill bc-mono' });
			if (isPeak) pill.dataset.top = 'true';
			pill.dataset.clickable = String(Boolean(onClickBucket));
			pill.createSpan({ text: b.label, cls: 'bc-tag-pill-lbl' });
			pill.createSpan({ text: String(b.count), cls: 'bc-tag-pill-cnt' });
			if (onClickBucket) {
				pill.addEventListener('click', (ev) => {
					ev.stopPropagation();
					onClickBucket(b.value, b.rangeEnd);
				});
			}
			bindChartTooltip(pill, {
				title: b.label,
				value: String(b.count),
				sub: `${b.pct.toFixed(1)}%`,
				hint: onClickBucket ? t('chart_click_filter') : undefined,
			});
		});
	} else if (style === 'bar-horizontal') {
		const list = wrap.createDiv('bc-ranking-list bc-scroll');
		const nonEmpty = res.buckets.filter(b => b.count > 0);
		nonEmpty.forEach((b, idx) => {
			const isPeak = res.modeValue !== null && b.value === res.modeValue;
			const row = list.createDiv('bc-ranking-row');
			if (onClickBucket) row.onclick = () => onClickBucket(b.value, b.rangeEnd);
			else row.style.cursor = 'default';
			const top = row.createDiv('bc-ranking-top');
			const lbl = top.createSpan({ text: b.label, cls: 'bc-mono' });
			lbl.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;';
			const val = top.createSpan({ text: `${b.count} · ${Math.round(b.pct)}%`, cls: 'bc-mono' });
			val.style.cssText = 'color:var(--bc-ink-muted);flex-shrink:0;';

			const track = row.createDiv('bc-bar-track');
			track.style.marginTop = '0';
			const fill = track.createDiv('bc-bar-fill');
			fill.style.width = `${Math.max(3, Math.round((b.count / maxCount) * 100))}%`;
			fill.style.background = resolveBucketColor(idx, Math.max(1, nonEmpty.length - 1), isPeak);

			bindChartTooltip(row, {
				title: b.label,
				value: String(b.count),
				sub: `${b.pct.toFixed(1)}%`,
				hint: onClickBucket ? t('chart_click_filter') : undefined,
			});
		});
	} else if (style === 'donut') {
		const nonEmpty = res.buckets.filter(b => b.count > 0);
		renderEditorialDonut({
			parent: wrap,
			totalText: res.average.toFixed(2),
			totalSubLabel: t('stat_avg'),
			entries: nonEmpty.map((b, idx) => {
				const isPeak = res.modeValue !== null && b.value === res.modeValue;
				return {
					label: b.label,
					valueText: String(b.count),
					percent: Math.round(b.pct),
					fraction: res.total > 0 ? b.count / res.total : 0,
					color: resolveBucketColor(idx, Math.max(1, nonEmpty.length - 1), isPeak),
					tooltipSub: `${b.pct.toFixed(1)}%`,
					onClick: onClickBucket ? () => onClickBucket(b.value, b.rangeEnd) : undefined,
				};
			}),
		});
	} else {
		// Default: Vertical Spectrum Bars (`bar-vertical`)
		const chart = wrap.createDiv('bc-score-chart');
		chart.style.gridTemplateColumns = `repeat(${res.buckets.length}, minmax(0, 1fr))`;

		res.buckets.forEach((b, idx) => {
			const col = chart.createEl('button', {
				type: 'button',
				cls: 'bc-score-col',
			});
			if (onClickBucket && b.count > 0) {
				col.onclick = () => onClickBucket(b.value, b.rangeEnd);
			} else {
				col.disabled = b.count === 0;
			}

			col.createSpan({ text: b.count > 0 ? String(b.count) : '', cls: 'bc-score-val bc-mono' });
			const bar = col.createDiv('bc-score-bar');
			const hPct = b.count > 0 ? Math.max(5, Math.round((b.count / maxCount) * 100)) : 0;
			bar.style.height = `${hPct}%`;

			const pos = idx / totalCols;
			const tier = pos < 0.28 ? 'low' : pos < 0.56 ? 'mid' : pos < 0.82 ? 'good' : 'high';
			bar.dataset.tier = tier;
			if (res.modeValue !== null && b.value === res.modeValue && b.count > 0) {
				bar.dataset.peak = 'true';
			}

			bindChartTooltip(col, {
				title: b.label,
				value: String(b.count),
				sub: `${b.pct.toFixed(1)}%`,
				hint: (onClickBucket && b.count > 0) ? t('chart_click_filter') : undefined,
			});
		});

		const axis = wrap.createDiv('bc-score-axis bc-mono');
		axis.style.gridTemplateColumns = `repeat(${res.buckets.length}, minmax(0, 1fr))`;
		for (const b of res.buckets) {
			axis.createSpan({ text: b.label });
		}
	}

	// Clean framed 4-column editorial summary cards (toggleable!)
	if (opts.showSummary !== false) {
		renderWidgetSummaryStrip(wrap, [
			{
				label: t('score_stat_count'),
				value: res.total.toLocaleString(),
				sub: t('score_stat_scored'),
				hue: 1,
			},
			{
				label: t('score_stat_avg'),
				value: res.average.toFixed(2),
				sub: opts.scaleMax ? t('score_stat_out_of', { max: opts.scaleMax }) : `${res.minVal}–${res.maxVal}`,
				hue: 2,
			},
			{
				label: t('score_stat_mode'),
				value: res.modeLabel,
				sub: res.modeCount > 0 ? `${res.modeCount} (${Math.round((res.modeCount / res.total) * 100)}%)` : '—',
				hue: 3,
			},
			{
				label: t('score_stat_top'),
				value: `${Math.round(res.topTierPct)}%`,
				sub: `${res.topTierCount} (≥ ${Number.isInteger(res.topTierThreshold) ? res.topTierThreshold : res.topTierThreshold.toFixed(1)})`,
				hue: 4,
			},
		]);
	}
}

/** Stats Widget renderer for `score_dist`. */
export function renderScoreDistWidget(ctx: WidgetRenderContext): number {
	const { container, config, records, space, onDrillFilter, onDrillRules } = ctx;
	const scaleHint = space.features.diaryRatingField === config.field
		? space.features.diaryRatingScale
		: undefined;
	const res = aggregateDiscreteScores(records, config.field, space.formulas, scaleHint);

	renderDiscreteScoreChart({
		container,
		res,
		field: config.field,
		scaleMax: scaleHint,
		chartStyle: config.chartStyle ?? 'bar-vertical',
		showSummary: shouldShowSummary(config),
		onClickBucket: (onDrillFilter || onDrillRules)
			? (val, rangeEnd) => {
				if (rangeEnd !== undefined) {
					if (onDrillRules) {
						onDrillRules({
							rules: [
								{ id: 'score-min', property: config.field, operator: 'gte', value: String(val) },
								{ id: 'score-max', property: config.field, operator: 'lte', value: String(rangeEnd) },
							],
							label: `${config.field}: ${val}–${rangeEnd}`,
						});
					} else if (onDrillFilter) {
						onDrillFilter(config.field, String(val), false, 'gte');
					}
				} else if (onDrillFilter) {
					onDrillFilter(config.field, String(val), false, 'is');
				} else if (onDrillRules) {
					onDrillRules({
						rules: [{ id: 'score-val', property: config.field, operator: 'is', value: String(val) }],
						label: `${config.field}: ${val}`,
					});
				}
			}
			: undefined,
	});

	return res.missingCount;
}
