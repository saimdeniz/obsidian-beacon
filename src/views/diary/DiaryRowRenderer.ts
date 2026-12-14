import type { DiaryLayoutMode, SpaceConfig, VaultRecord } from '../../types';
import type { SpaceIndex } from '../../core/SpaceIndex';
import { daysBetweenInclusive, getIsoWeekdayIndex } from '../../core/DateUtils';
import { isValueEmpty } from '../../core/QueryEngine';
import { appendStarRating, extractRecordRating } from '../../core/RatingUtils';
import { createIcon } from '../../ui/primitives';
import { applyPosterDisplayVars } from '../../ui/primitives/PosterDisplayPopover';
import { t, tList } from '../../i18n';
import { renderPosterCard, resolveSpacePosterStyle } from '../calendar/CalendarHelpers';
import type { OnThisDayHit } from '../home/HomeHelpers';
import type { DiaryColumnMeta, ParsedDiaryRecord } from './DiaryIndex';

const IN_PROGRESS_INITIAL_CAP = 12;
const ON_THIS_DAY_LEDGER_CAP = 5;

/** Appends a typed Diary ledger cell (boolean, list micro-tag, number, or text). */
export function appendDiaryTypedCell(parent: HTMLElement, col: DiaryColumnMeta, raw: unknown): void {
	const cell = document.createElement('div');
	cell.className = `bc-diary-col-cell bc-diary-col-${col.type}`;

	if (col.type === 'boolean') {
		const isTrue = raw === true || String(raw ?? '').toLowerCase() === 'true';
		if (isTrue) {
			createIcon(cell, 'check', 13);
			cell.style.color = 'var(--bc-accent)';
		} else {
			cell.textContent = '—';
			cell.style.color = 'var(--bc-ink-faint)';
		}
	} else if (col.type === 'list' && Array.isArray(raw)) {
		const items = raw.map(v => String(v ?? '').trim()).filter(Boolean);
		if (!items.length) {
			cell.textContent = '—';
			cell.style.color = 'var(--bc-ink-faint)';
		} else {
			const chip = document.createElement('span');
			chip.className = 'bc-diary-micro-tag';
			chip.textContent = items[0];
			cell.appendChild(chip);
			if (items.length > 1) {
				const more = document.createElement('span');
				more.className = 'bc-mono';
				more.textContent = `+${items.length - 1}`;
				more.style.cssText = 'font-size:10px;color:var(--bc-ink-faint);margin-left:4px;';
				cell.appendChild(more);
			}
		}
	} else if (isValueEmpty(raw)) {
		cell.textContent = '—';
		cell.style.color = 'var(--bc-ink-faint)';
	} else {
		const str = Array.isArray(raw) ? raw.join(', ') : String(raw);
		cell.textContent = str;
		cell.title = str;
	}
	parent.appendChild(cell);
}

/** Renders the optional Diary "In Progress" active-entries ledger section. */
export function renderDiaryInProgressSection(params: {
	parent: HTMLElement;
	space: SpaceConfig;
	spaceIndex: SpaceIndex;
	inProgress: ParsedDiaryRecord[];
	allOrdered: VaultRecord[];
	coverKey: string | undefined;
	showAllInProgress: boolean;
	fmtShort: (d: Date) => string;
	today: Date;
	onOpenInspector: (space: SpaceConfig, records: VaultRecord[], filePath: string) => void;
	onExpandAll: () => void;
}): void {
	const {
		parent,
		space,
		spaceIndex,
		inProgress,
		allOrdered,
		coverKey,
		showAllInProgress,
		fmtShort,
		today,
		onOpenInspector,
		onExpandAll,
	} = params;

	const sec = parent.createDiv('bc-diary-section');
	const head = sec.createDiv('bc-diary-month-head bc-diary-active-head');
	const headLeft = head.createSpan({ cls: 'bc-mono' });
	headLeft.style.cssText = 'display:inline-flex;align-items:center;gap:6px;font-size:12px;text-transform:uppercase;color:var(--bc-accent);';
	createIcon(headLeft, 'circle-dot', 12);
	headLeft.createSpan({ text: t('diary_in_progress') });
	head.createSpan({ text: String(inProgress.length), cls: 'bc-mono' }).style.color = 'var(--bc-ink-faint)';

	const shown = showAllInProgress ? inProgress : inProgress.slice(0, IN_PROGRESS_INITIAL_CAP);
	const frag = document.createDocumentFragment();

	for (const item of shown) {
		const row = document.createElement('div');
		row.className = 'bc-diary-row';
		row.onclick = () => onOpenInspector(space, allOrdered, item.rec.filePath);

		const left = document.createElement('div');
		left.className = 'bc-diary-row-left';

		const dayCol = document.createElement('div');
		dayCol.className = 'bc-diary-day-col';
		const dNum = document.createElement('div');
		dNum.className = 'bc-mono';
		dNum.textContent = t('diary_day_n', { n: daysBetweenInclusive(item.start!, today) });
		dNum.style.cssText = 'font-size:11px;color:var(--bc-accent);';
		const sLbl = document.createElement('div');
		sLbl.className = 'bc-mono';
		sLbl.textContent = fmtShort(item.start!);
		sLbl.style.cssText = 'font-size:11px;color:var(--bc-ink-faint);';
		dayCol.appendChild(dNum);
		dayCol.appendChild(sLbl);
		left.appendChild(dayCol);

		if (coverKey) {
			const src = spaceIndex.resolveImageSrc(item.rec.fields[coverKey]);
			if (src) {
				const img = document.createElement('img');
				img.className = 'bc-diary-thumb';
				img.src = src;
				img.loading = 'lazy';
				img.decoding = 'async';
				left.appendChild(img);
			}
		}

		const info = document.createElement('div');
		info.style.minWidth = '0';
		const ttl = document.createElement('div');
		ttl.className = 'bc-display';
		ttl.textContent = item.rec.title;
		ttl.style.cssText = 'font-size:15px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
		const sub = document.createElement('div');
		sub.className = 'bc-diary-span-row';
		const st = document.createElement('span');
		st.className = 'bc-diary-span-text';
		st.textContent = t('diary_started', { date: fmtShort(item.start!) });
		sub.appendChild(st);
		info.appendChild(ttl);
		info.appendChild(sub);
		left.appendChild(info);

		const right = document.createElement('div');
		right.className = 'bc-diary-row-right';
		const badge = document.createElement('span');
		badge.className = 'bc-diary-pill';
		badge.textContent = t('diary_active');
		right.appendChild(badge);

		row.appendChild(left);
		row.appendChild(right);
		frag.appendChild(row);
	}
	sec.appendChild(frag);

	if (!showAllInProgress && inProgress.length > IN_PROGRESS_INITIAL_CAP) {
		const expandBtn = sec.createEl('button', {
			type: 'button',
			cls: 'bc-load-sentinel',
			text: t('diary_show_all', { count: inProgress.length }),
		});
		expandBtn.onclick = onExpandAll;
	}
}

/**
 * Renders the layout-aware "On This Day" anniversary section in History:
 * - Poster layout: native day-group rule header + full `renderPosterCard` grid matching live Display settings
 * - Ledger layout: native accent section rule + column-aligned `.bc-diary-ledger-row` rows
 */
export function renderDiaryOnThisDaySection(params: {
	parent: HTMLElement;
	layout: DiaryLayoutMode;
	space: SpaceConfig;
	spaceIndex: SpaceIndex;
	hits: OnThisDayHit[];
	dateField: string | undefined;
	coverKey: string | undefined;
	collapsed: boolean;
	today: Date;
	ledgerGridTemplate: string;
	hasSpanCol: boolean;
	hasRatingCol: boolean;
	columns: DiaryColumnMeta[];
	showAllOnThisDay: boolean;
	onExpandAllOnThisDay: () => void;
	onFilterMonth: (year: number, month: number) => void;
	onFilterYear: (year: number) => void;
	onToggleCollapse: () => void;
	onOpenInspector: (space: SpaceConfig, records: VaultRecord[], filePath: string) => void;
}): void {
	const {
		parent,
		layout,
		space,
		spaceIndex,
		hits,
		dateField,
		coverKey,
		collapsed,
		today,
		ledgerGridTemplate,
		hasSpanCol,
		hasRatingCol,
		columns,
		showAllOnThisDay,
		onExpandAllOnThisDay,
		onFilterMonth,
		onFilterYear,
		onToggleCollapse,
		onOpenInspector,
	} = params;
	if (!hits.length) return;

	const ms = tList('months_short');
	const daysShort = tList('days_short');
	const dateLabel = `${ms[today.getMonth()].toUpperCase()} ${String(today.getDate()).padStart(2, '0')}`;
	const pool = hits.map(h => h.rec);

	if (layout === 'posters') {
		applyPosterDisplayVars(parent, 'hist', resolveSpacePosterStyle(space, space.features.diaryPosterStyle));
		const sec = parent.createDiv(`bc-hist-day-group bc-otd-poster-group${collapsed ? ' is-collapsed' : ''}`);
		const head = sec.createDiv('bc-hist-day-head bc-otd-rule-head');

		const left = head.createDiv('bc-hist-day-left');
		const ico = createIcon(left, 'calendar-clock', 14, 'bc-otd-rule-ico');
		ico.style.alignSelf = 'center';
		left.createSpan({ text: t('otd_title'), cls: 'bc-otd-poster-title bc-display' });
		left.createSpan({ text: dateLabel, cls: 'bc-hist-wk bc-mono' });
		if (dateField) left.createSpan({ text: `· ${dateField}`, cls: 'bc-hist-wk bc-mono' });

		const toggleBtn = head.createEl('button', { type: 'button', cls: 'bc-otd-collapse-btn bc-mono' });
		toggleBtn.createSpan({ text: t('cal_entries_count', { count: hits.length }) });
		createIcon(toggleBtn, collapsed ? 'chevron-right' : 'chevron-down', 13);
		toggleBtn.onclick = onToggleCollapse;

		if (collapsed) return;

		const strip = sec.createDiv('bc-hist-poster-strip');
		const showRating = Boolean(space.features.diaryRatingField);
		for (const hit of hits) {
			renderPosterCard({
				parent: strip,
				record: hit.rec,
				space,
				spaceIndex,
				badge: `${hit.year} · ${t('otd_years_ago', { n: hit.yearsAgo })}`,
				showRating,
				onClick: () => onOpenInspector(space, pool, hit.rec.filePath),
			});
		}
		return;
	}

	// Native Broadsheet Ledger Layout (zero foreign box; exact column alignment with ledger below)
	const sec = parent.createDiv(`bc-diary-section bc-otd-ledger-sec${collapsed ? ' is-collapsed' : ''}`);
	const head = sec.createEl('button', { type: 'button', cls: 'bc-otd-ledger-head' });
	const headLeft = head.createSpan('bc-otd-head-left bc-mono');
	createIcon(headLeft, 'calendar-clock', 13);
	headLeft.createSpan({ text: t('otd_title'), cls: 'bc-otd-title' });
	headLeft.createSpan({ text: dateLabel, cls: 'bc-otd-date' });
	headLeft.createSpan({ text: String(hits.length), cls: 'bc-otd-cnt' });

	const headRight = head.createSpan('bc-otd-head-right bc-mono');
	if (dateField) headRight.createSpan({ text: dateField, cls: 'bc-otd-field' });
	createIcon(headRight, collapsed ? 'chevron-right' : 'chevron-down', 13);
	head.onclick = onToggleCollapse;

	if (collapsed) return;

	const ledgerWrap = sec.createDiv('bc-diary-ledger-scroll bc-scroll');
	const ledger = ledgerWrap.createDiv('bc-diary-ledger');
	const rowsHost = ledger.createDiv('bc-diary-ledger-rows');
	const doc = parent.ownerDocument;

	const shownHits = showAllOnThisDay ? hits : hits.slice(0, ON_THIS_DAY_LEDGER_CAP);
	for (const hit of shownHits) {
		const row = doc.createElement('div');
		row.className = 'bc-diary-ledger-row bc-otd-ledger-row';
		row.style.gridTemplateColumns = ledgerGridTemplate;
		row.onclick = () => onOpenInspector(space, pool, hit.rec.filePath);

		// 1. Clickable MONTH / YEAR Stamp (identical button structure to Ledger rows below)
		const monthCell = doc.createElement('div');
		monthCell.className = 'bc-diary-month-cell';
		const stamp = doc.createElement('div');
		stamp.className = 'bc-diary-stamp';
		const hitMonth = hit.date.getUTCMonth() + 1;
		const moBtn = doc.createElement('button');
		moBtn.type = 'button';
		moBtn.className = 'bc-diary-stamp-mo';
		moBtn.textContent = ms[hitMonth - 1].toUpperCase();
		moBtn.title = t('diary_filter_month_tip', { month: ms[hitMonth - 1], year: hit.year });
		moBtn.onclick = (e) => {
			e.stopPropagation();
			onFilterMonth(hit.year, hitMonth);
		};
		const yrBtn = doc.createElement('button');
		yrBtn.type = 'button';
		yrBtn.className = 'bc-diary-stamp-yr';
		yrBtn.textContent = String(hit.year);
		yrBtn.title = t('diary_filter_year_tip', { year: hit.year });
		yrBtn.onclick = (e) => {
			e.stopPropagation();
			onFilterYear(hit.year);
		};
		stamp.appendChild(moBtn);
		stamp.appendChild(yrBtn);
		monthCell.appendChild(stamp);
		row.appendChild(monthCell);

		// 2. DAY + Weekday
		const dayCell = doc.createElement('div');
		dayCell.className = 'bc-diary-day-cell';
		const dayBig = doc.createElement('div');
		dayBig.className = 'bc-diary-day-num';
		dayBig.textContent = String(hit.date.getUTCDate()).padStart(2, '0');
		const wk = doc.createElement('div');
		wk.className = 'bc-diary-day-wk';
		wk.textContent = daysShort[getIsoWeekdayIndex(hit.date)];
		dayCell.appendChild(dayBig);
		dayCell.appendChild(wk);
		row.appendChild(dayCell);

		// 3. ENTRY (Thumb + Title + Years-Ago Pill)
		const entryCell = doc.createElement('div');
		entryCell.className = 'bc-diary-entry-cell';
		if (coverKey) {
			const src = spaceIndex.resolveImageSrc(hit.rec.fields[coverKey]);
			if (src) {
				const img = doc.createElement('img');
				img.className = 'bc-diary-thumb';
				img.src = src;
				img.loading = 'lazy';
				img.decoding = 'async';
				entryCell.appendChild(img);
			}
		}
		const titleWrap = doc.createElement('div');
		titleWrap.className = 'bc-diary-title-wrap';
		const ttl = doc.createElement('div');
		ttl.className = 'bc-diary-entry-title bc-display';
		ttl.textContent = hit.rec.title;
		ttl.title = hit.rec.title;
		titleWrap.appendChild(ttl);
		const agoBadge = doc.createElement('span');
		agoBadge.className = 'bc-otd-yr bc-mono';
		agoBadge.textContent = t('otd_years_ago', { n: hit.yearsAgo });
		titleWrap.appendChild(agoBadge);
		entryCell.appendChild(titleWrap);
		row.appendChild(entryCell);

		// 4. SPAN column (if present)
		if (hasSpanCol) {
			const spanCell = doc.createElement('div');
			spanCell.className = 'bc-diary-span-cell';
			const sTxt = doc.createElement('span');
			sTxt.className = 'bc-diary-span-text';
			sTxt.textContent = hit.iso;
			spanCell.appendChild(sTxt);
			row.appendChild(spanCell);
		}

		// 5. RATING column (if present)
		if (hasRatingCol) {
			const rCell = doc.createElement('div');
			rCell.className = 'bc-diary-rating-cell';
			const rating = extractRecordRating(hit.rec, space);
			if (rating) appendStarRating(rCell, rating.stars, 11);
			else {
				const dash = doc.createElement('span');
				dash.className = 'bc-mono';
				dash.style.color = 'var(--bc-ink-faint)';
				dash.textContent = '—';
				rCell.appendChild(dash);
			}
			row.appendChild(rCell);
		}

		// 6. Custom metadata columns
		for (const col of columns) {
			appendDiaryTypedCell(row, col, hit.rec.fields[col.key]);
		}

		// 7. Trailing spacer column
		row.appendChild(doc.createElement('div'));
		rowsHost.appendChild(row);
	}

	if (!showAllOnThisDay && hits.length > ON_THIS_DAY_LEDGER_CAP) {
		const expandBtn = sec.createEl('button', {
			type: 'button',
			cls: 'bc-load-sentinel',
			text: t('diary_show_all', { count: hits.length }),
		});
		expandBtn.onclick = onExpandAllOnThisDay;
	}
}
