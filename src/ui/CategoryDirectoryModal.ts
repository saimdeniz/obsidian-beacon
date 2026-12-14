import type { DistributionEntry } from '../core/Aggregator';
import { formatNumberCompact } from '../core/DateUtils';
import { renderWidgetSummaryStrip } from '../widgets/SummaryStrip';
import { attachBatchLoader, createEditorialSegmented, createIcon } from './primitives';
import { createEditorialModal } from './primitives/ModalShell';
import { formatLocaleNumber, t } from '../i18n';

const SERIES_VARS = ['--bc-s1', '--bc-s2', '--bc-s3', '--bc-s4', '--bc-s5', '--bc-s6'] as const;

/**
 * Full searchable & sortable Editorial Directory Modal for high-cardinality fields
 * (e.g. 200+ tags, publishers, authors, genres) triggered by "+N more · View all" on widgets.
 */
export function openCategoryDirectoryModal(params: {
	studioRoot: HTMLElement;
	title: string;
	field: string;
	entries: DistributionEntry[];
	onSelectValue: (value: string) => void;
}): void {
	const { studioRoot, title, field, entries, onSelectValue } = params;

	const modal = createEditorialModal({
		studioRoot,
		boxClass: 'bc-dir-modal',
		title,
		subtitle: field,
		titleFontSize: '18px',
	});
	const { box, close } = modal;

	let searchTimer: number | null = null;
	let focusTimer: number | null = null;
	let observers: IntersectionObserver[] = [];
	const clearObservers = () => {
		for (const obs of observers) obs.disconnect();
		observers = [];
	};
	modal.onDispose(() => {
		clearObservers();
		if (searchTimer !== null) {
			window.clearTimeout(searchTimer);
			searchTimer = null;
		}
		if (focusTimer !== null) {
			window.clearTimeout(focusTimer);
			focusTimer = null;
		}
	});

	// Fixed Top Framed Multi-Hue Summary Strip (Unique · Total · Top Value · Top Share)
	const totalSum = entries.reduce((acc, e) => acc + e.value, 0);
	const topEntry = entries[0];
	const summaryWrap = box.createDiv('bc-dir-summary-wrap');
	renderWidgetSummaryStrip(summaryWrap, [
		{
			label: t('dir_stat_unique'),
			value: formatLocaleNumber(entries.length),
			hue: 1,
		},
		{
			label: t('dir_stat_total'),
			value: formatNumberCompact(totalSum, 1),
			hue: 2,
		},
		{
			label: t('dir_stat_top'),
			value: topEntry ? topEntry.label : '—',
			sub: topEntry ? formatNumberCompact(topEntry.value, 1) : undefined,
			hue: 3,
			onClick: topEntry ? () => { close(); onSelectValue(topEntry.label); } : undefined,
		},
		{
			label: t('sum_share'),
			value: topEntry ? `${topEntry.percent}%` : '—',
			hue: 4,
		},
	]);

	const toolbar = box.createDiv('bc-dir-toolbar');
	const searchWrap = toolbar.createDiv('bc-dir-search-wrap');
	createIcon(searchWrap, 'search', 14);
	const searchIn = searchWrap.createEl('input', {
		type: 'text',
		cls: 'bc-input',
		placeholder: t('dir_search_ph'),
	});
	searchIn.style.cssText = 'flex:1;min-width:0;';

	let sortMode: 'count' | 'alpha' = 'count';
	createEditorialSegmented<'count' | 'alpha'>({
		parent: toolbar,
		value: sortMode,
		options: [
			{ value: 'count', label: t('dir_sort_count') },
			{ value: 'alpha', label: 'A–Z' },
		],
		onChange: (m) => { sortMode = m; drawList(); },
	});

	const listHost = box.createDiv('bc-dir-list bc-scroll');
	let maxVal = 1;
	for (let i = 0; i < entries.length; i++) {
		if (entries[i].value > maxVal) maxVal = entries[i].value;
	}

	const drawList = () => {
		if (searchTimer !== null) {
			window.clearTimeout(searchTimer);
			searchTimer = null;
		}
		clearObservers();
		listHost.empty();
		listHost.scrollTop = 0;
		const q = searchIn.value.trim().toLowerCase();
		const filtered = q ? entries.filter(e => e.label.toLowerCase().includes(q)) : entries;
		const sorted = sortMode === 'alpha'
			? [...filtered].sort((a, b) => a.label.localeCompare(b.label))
			: filtered;

		if (!sorted.length) {
			listHost.createDiv({ text: t('empty_records'), cls: 'bc-widget-empty' });
			return;
		}

		const rowsHost = listHost.createDiv();
		rowsHost.style.cssText = 'display:flex;flex-direction:column;';

		attachBatchLoader({
			parent: listHost,
			total: sorted.length,
			batchSize: 60,
			rootMargin: '240px',
			registerObserver: (obs) => observers.push(obs),
			onRenderBatch: (start, end) => {
				const frag = document.createDocumentFragment();
				for (let idx = start; idx < end; idx++) {
					const e = sorted[idx];
					const row = document.createElement('button');
					row.type = 'button';
					row.className = 'bc-dir-row';
					row.onclick = () => {
						close();
						onSelectValue(e.label);
					};

					const top = document.createElement('div');
					top.className = 'bc-dir-row-top';

					const leftWrap = document.createElement('div');
					leftWrap.className = 'bc-dir-left';
					const rank = document.createElement('span');
					rank.className = 'bc-mono bc-dir-rank';
					rank.textContent = String(idx + 1).padStart(2, '0');
					if (idx === 0 && sortMode === 'count') rank.style.color = 'var(--bc-accent)';

					const lbl = document.createElement('span');
					lbl.className = 'bc-dir-label';
					lbl.textContent = e.label;
					lbl.title = e.label;
					leftWrap.appendChild(rank);
					leftWrap.appendChild(lbl);

					const rightWrap = document.createElement('div');
					rightWrap.className = 'bc-dir-right';
					const cnt = document.createElement('span');
					cnt.className = 'bc-mono bc-dir-val';
					cnt.textContent = formatNumberCompact(e.value, 1);
					const pct = document.createElement('span');
					pct.className = 'bc-mono bc-dir-pct';
					pct.textContent = `${e.percent}%`;
					rightWrap.appendChild(cnt);
					rightWrap.appendChild(pct);
					createIcon(rightWrap, 'arrow-up-right', 12, 'bc-dir-go');

					top.appendChild(leftWrap);
					top.appendChild(rightWrap);

					const track = document.createElement('div');
					track.className = 'bc-dir-track';
					const fill = document.createElement('div');
					fill.className = 'bc-dir-fill';
					fill.style.width = `${Math.max(2, Math.round((e.value / maxVal) * 100))}%`;
					fill.style.background = `var(${SERIES_VARS[idx % SERIES_VARS.length]})`;
					track.appendChild(fill);

					row.appendChild(top);
					row.appendChild(track);
					frag.appendChild(row);
				}
				rowsHost.appendChild(frag);
			},
		});
	};

	searchIn.addEventListener('input', () => {
		if (searchTimer !== null) window.clearTimeout(searchTimer);
		searchTimer = window.setTimeout(() => {
			searchTimer = null;
			if (modal.isOpen()) drawList();
		}, 120);
	});

	drawList();
	focusTimer = window.setTimeout(() => {
		focusTimer = null;
		if (searchIn.isConnected) searchIn.focus();
	}, 20);
}
