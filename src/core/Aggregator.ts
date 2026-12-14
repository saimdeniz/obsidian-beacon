import {
	computeMetric,
	computePeriodDelta,
	countMissing,
	formulaStats,
	numericStats,
	type NumericStats,
	type PeriodDeltaResult,
} from './aggregation/MetricAggregator';
import {
	coverage,
	distribution,
	funnel,
	histogram,
	ranking,
	type CoverageEntry,
	type DistributionEntry,
	type DistributionResult,
	type FunnelStage,
	type HistogramBucket,
	type HistogramResult,
} from './aggregation/CategoryAggregator';
import {
	activitySeries,
	computeDateStreaks,
	heatmap,
	isoWeekDateRange,
	weekdaySeries,
	type ActivitySeriesOptions,
	type ActivitySeriesResult,
	type DateStreakResult,
	type HeatmapResult,
} from './aggregation/TimeAggregator';
import {
	crosstabCells,
	crosstabKey,
	crosstabMatrix,
	type CrosstabCell,
	type CrosstabResult,
} from './aggregation/BivariateAggregator';

export {
	activitySeries,
	computeDateStreaks,
	crosstabCells,
	crosstabKey,
	crosstabMatrix,
	isoWeekDateRange,
};

export type {
	ActivitySeriesOptions,
	ActivitySeriesResult,
	CoverageEntry,
	CrosstabCell,
	CrosstabResult,
	DateStreakResult,
	DistributionEntry,
	DistributionResult,
	FunnelStage,
	HeatmapResult,
	HistogramBucket,
	HistogramResult,
	NumericStats,
	PeriodDeltaResult,
};

export const Aggregator = {
	countMissing,
	numericStats,
	computeMetric,
	formulaStats,
	computePeriodDelta,
	distribution,
	histogram,
	ranking,
	funnel,
	coverage,
	activitySeries,
	weekdaySeries,
	heatmap,
	computeDateStreaks,
	isoWeekDateRange,
	crosstabMatrix,
};
