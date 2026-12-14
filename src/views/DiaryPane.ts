import type { BeaconSettings, DiaryLayoutMode, SpaceConfig, VaultRecord } from '../types';
import type { SpaceIndex } from '../core/SpaceIndex';
import { daysBetweenInclusive, formatDateUTC, getIsoWeekdayIndex } from '../core/DateUtils';
import { appendStarRating } from '../core/RatingUtils';
import {
	attachBatchLoader,
	createEditorialDropdown,
	createEditorialSegmented,
	createIcon,
	renderPaginationBar,
} from '../ui/primitives';
import {
	applyPosterDisplayVars,
	openPosterDisplayPopover,
} from '../ui/primitives/PosterDisplayPopover';
import { t, tList } from '../i18n';
import { resolveSpacePosterStyle } from './calendar/CalendarHelpers';
import {
	buildDiaryEventStream,
	parseDiaryRecords,
	type DiaryColumnMeta,
	type DiarySortMode,
	type DiaryTimelineMode,
	type ParsedDiaryRecord,
} from './diary/DiaryIndex';
import { resolveOnThisDay } from './home/HomeHelpers';
import {
	appendDiaryTypedCell,
	renderDiaryInProgressSection,
	renderDiaryOnThisDaySection,
} from './diary/DiaryRowRenderer';
import { renderDiaryPosterView } from './diary/DiaryPosterView';

const DIARY_BATCH_SIZE = 40;

export interface DiaryPaneCallbacks {
	settings: BeaconSettings;
	spaceIndex: SpaceIndex;
	onSave?: (fullRefresh?: boolean) => Promise<void>;
	onOpenSettings: () => void;
	onOpenFile: (filePath: string) => void;
	onOpenInspector: (space: SpaceConfig, records: VaultRecord[], filePath: string) => void;
}

/**
 * Editorial History (Diary) UI Controller:
 * - Supports both Ledger (Letterboxd style) and Poster History (Trakt History style)
 * - Dynamic per-Space Rating property normalized mathematically to 5★ with half-stars
 * - Sortable by Date or Rating with progressive BatchLoader scrolling
 */
export class DiaryPane {
	private selectedYear: number | 'all' = 'all';
	private selectedMonth: number | null = null;
	private timelineMode: DiaryTimelineMode = 'completed';
	private sortMode: DiarySortMode = 'date-desc';
	private searchQuery = '';
	private showAllInProgress = false;
	private showAllOnThisDay = false;
	private onThisDayCollapsed = false;
	private observers: IntersectionObserver[] = [];
	private searchRaf: number | null = null;
	private rafWin: Window | null = null;
	private currentPage = 1;
	private lastSpaceId = '';

	private cacheKey = '';
	private cachedParsed: ParsedDiaryRecord[] = [];
	private cachedCols: DiaryColumnMeta[] = [];

	constructor(private cb: DiaryPaneCallbacks) {}

	updateCallbacks(partial: Partial<DiaryPaneCallbacks>): void {
		Object.assign(this.cb, partial);
	}

	public destroy(): void {
		this.clearObservers();
		if (this.searchRaf !== null) {
			(this.rafWin ?? window).cancelAnimationFrame(this.searchRaf);
			this.searchRaf = null;
		}
		this.rafWin = null;
	}

	private clearObservers(): void {
		for (const obs of this.observers) obs.disconnect();
		this.observers = [];
	}

	private ensureIndex(space: SpaceConfig, records: VaultRecord[], startKey?: string, endKey?: string) {
		const userCols = (space.features.diaryDisplayFields ?? []).slice(0, 3);
		const ratingKey = space.features.diaryRatingField ?? '';
		const ratingScale = space.features.diaryRatingScale ?? 10;
		const indexVersion = (this.cb.spaceIndex as { getVersion?: () => number }).getVersion?.() ?? 0;
		const key = [
			space.id, indexVersion, startKey ?? '', endKey ?? '', ratingKey, ratingScale, userCols.join(','),
			records.length, records[0]?.filePath ?? '', records[records.length - 1]?.filePath ?? '',
		].join('|');

		if (this.cacheKey !== key) {
			const res = parseDiaryRecords(space, records, this.cb.spaceIndex.getSchema(space), startKey, endKey);
			this.cacheKey = key;
			this.cachedParsed = res.parsed;
			this.cachedCols = res.columns;
		}
		return { parsed: this.cachedParsed, columns: this.cachedCols };
	}

	render(container: HTMLElement): void {
		this.clearObservers();
		if (this.searchRaf !== null) { (this.rafWin ?? window).cancelAnimationFrame(this.searchRaf); this.searchRaf = null; }
		const doc = container.ownerDocument;
		this.rafWin = doc.defaultView ?? window;

		const { settings, spaceIndex } = this.cb;
		const space = settings.spaces.find(s => s.id === settings.activeSpaceId);
		if (!space) return;
		if (this.lastSpaceId !== space.id) {
			this.lastSpaceId = space.id;
			this.currentPage = 1;
		}

		const startKey = space.features.diaryStartDate;
		const endKey = space.features.diaryEndDate;
		const coverKey = space.roles.coverImage;
		const showInProgress = space.features.diaryShowInProgress ?? true;
		const layout: DiaryLayoutMode = space.features.diaryLayout ?? 'ledger';
		const ratingKey = space.features.diaryRatingField;
		const ratingScale = space.features.diaryRatingScale ?? 10;

		const wrap = container.createDiv('bc-diary-container');
		const subbar = wrap.createDiv('bc-subbar bc-diary-subbar');
		const subLeft = subbar.createDiv('bc-subbar-left');
		subLeft.createEl('h1', { text: `${space.name} · ${t('nav_diary')}`, cls: 'bc-page-title' });

		const pillHost = subLeft.createDiv();
		pillHost.style.cssText = 'display:inline-flex;align-items:center;gap:6px;';

		if (!startKey && !endKey) {
			const empty = wrap.createDiv('bc-empty-state');
			empty.createDiv({ text: t('diary_unconfigured'), cls: 'bc-empty-desc' });
			const cta = empty.createEl('button', { type: 'button', text: t('nav_settings'), cls: 'bc-btn bc-btn-accent' });
			cta.onclick = () => this.cb.onOpenSettings();
			return;
		}

		if (!startKey && this.timelineMode !== 'completed') this.timelineMode = 'completed';
		if (!endKey && startKey) this.timelineMode = 'started';

		const records = spaceIndex.getBaseRecords(space);
		const { parsed, columns } = this.ensureIndex(space, records, startKey, endKey);

		const subRight = subbar.createDiv('bc-subbar-right bc-diary-tools');

		if (startKey && endKey) {
			createEditorialSegmented<DiaryTimelineMode>({
				parent: subRight,
				value: this.timelineMode,
				options: [
					{ value: 'completed', label: t('diary_mode_completed') },
					{ value: 'started',   label: t('diary_mode_started') },
					{ value: 'both',      label: t('diary_mode_both') },
				],
				onChange: (mode) => { this.timelineMode = mode; this.currentPage = 1; rebuildAll(); },
			});
		}

		const sortOptions: { value: DiarySortMode; label: string }[] = [
			{ value: 'date-desc', label: t('hist_sort_date_desc') },
			{ value: 'date-asc',  label: t('hist_sort_date_asc') },
			...(ratingKey ? [
				{ value: 'rating-desc' as DiarySortMode, label: t('hist_sort_rating_desc') },
				{ value: 'rating-asc' as DiarySortMode,  label: t('hist_sort_rating_asc') },
			] : []),
		];
		if (!ratingKey && (this.sortMode === 'rating-desc' || this.sortMode === 'rating-asc')) {
			this.sortMode = 'date-desc';
		}

		createEditorialDropdown({
			parent: subRight,
			align: 'right',
			minWidth: '132px',
			mono: true,
			value: this.sortMode,
			options: sortOptions,
			onChange: (val) => {
				this.sortMode = val as DiarySortMode;
				this.currentPage = 1;
				renderBody();
			},
		});

		const yearHost = subRight.createDiv();
		const searchInput = subRight.createEl('input', {
			type: 'text',
			cls: 'bc-input',
			placeholder: t('base_search'),
			value: this.searchQuery,
		});
		searchInput.style.cssText = 'flex:1 1 130px;max-width:180px;min-width:96px;';
		searchInput.addEventListener('input', () => {
			this.searchQuery = searchInput.value;
			this.currentPage = 1;
			const win = this.rafWin ?? window;
			if (this.searchRaf !== null) win.cancelAnimationFrame(this.searchRaf);
			this.searchRaf = win.requestAnimationFrame(() => { this.searchRaf = null; renderBody(); });
		});
		searchInput.addEventListener('keydown', (e) => {
			if (e.key !== 'Escape' || searchInput.value.length === 0) return;
			e.preventDefault();
			e.stopPropagation();
			searchInput.value = '';
			this.searchQuery = '';
			this.currentPage = 1;
			renderBody();
		});

		const ledgerHost = wrap.createDiv();

		// Unified Display Popover (Ledger <-> Poster History + live Card Size, Cover/Contain, Aspect Ratio!)
		const dispBtn = subRight.createEl('button', { type: 'button', cls: 'bc-btn bc-btn-ghost' });
		createIcon(dispBtn, 'sliders-horizontal', 13);
		dispBtn.createSpan({ text: t('hist_display_btn') });
		dispBtn.onclick = () => {
			const curLayout: DiaryLayoutMode = space.features.diaryLayout ?? 'ledger';
			const cur = resolveSpacePosterStyle(space, space.features.diaryPosterStyle);
			const applyLive = (st: typeof cur) => {
				applyPosterDisplayVars(ledgerHost, 'hist', st);
			};
			openPosterDisplayPopover<DiaryLayoutMode>({
				host: dispBtn,
				align: 'right',
				width: '258px',
				value: cur,
				layoutMode: {
					label: t('set_diary_layout'),
					value: curLayout,
					closeOnChange: true,
					options: [
						{ value: 'ledger',  label: t('hist_layout_ledger') },
						{ value: 'posters', label: t('hist_layout_posters') },
					],
					onChange: async (nextLay) => {
						space.features.diaryLayout = nextLay;
						await this.cb.onSave?.(false);
						container.empty();
						this.render(container);
					},
				},
				showPosterControls: curLayout === 'posters',
				cardSize: { min: 100, max: 220, step: 4 },
				aspectRatio: { min: 0.6, max: 2.0, step: 0.05 },
				onInput: (next) => {
					space.features.diaryPosterStyle = { ...next };
					applyLive(next);
				},
				onChange: async (next) => {
					space.features.diaryPosterStyle = { ...next };
					applyLive(next);
					await this.cb.onSave?.(false);
				},
				resetToDefault: curLayout === 'posters' ? {
					label: t('hist_display_reset'),
					visible: Boolean(space.features.diaryPosterStyle),
					onReset: async () => {
						space.features.diaryPosterStyle = undefined;
						applyLive(resolveSpacePosterStyle(space));
						await this.cb.onSave?.(false);
					},
				} : undefined,
			});
		};
		const monthsShort = tList('months_short');
		const daysShort = tList('days_short');
		const fmtShort = (d: Date) => `${monthsShort[d.getUTCMonth()]} ${String(d.getUTCDate()).padStart(2, '0')}`;
		const today = new Date();
		const hasSpanCol = Boolean(startKey && endKey);
		const hasRatingCol = Boolean(ratingKey);

		const colWidths = columns.map(c => c.type === 'boolean' ? '56px' : c.type === 'number' ? '76px' : '118px');
		const ledgerGridTemplate = [
			'58px',
			'44px',
			'minmax(180px, 1fr)',
			...(hasSpanCol ? ['144px'] : []),
			...(hasRatingCol ? ['92px'] : []),
			...colWidths,
			'26px',
		].join(' ');

		const renderFilterPill = () => {
			pillHost.empty();
			if (this.selectedYear !== 'all') {
				const label = this.selectedMonth !== null
					? `${monthsShort[this.selectedMonth - 1]} ${this.selectedYear}`
					: String(this.selectedYear);
				const pill = pillHost.createEl('button', { type: 'button', cls: 'bc-btn bc-btn-ghost bc-mono' });
				pill.createSpan({ text: label });
				createIcon(pill, 'x', 12);
				pill.dataset.signal = 'true';
				pill.style.cssText = 'height:24px;min-height:24px;font-size:11px;';
				pill.onclick = () => {
					if (this.selectedMonth !== null) this.selectedMonth = null;
					else this.selectedYear = 'all';
					this.currentPage = 1;
					rebuildAll();
				};
			} else {
				const spanMeta = startKey && endKey ? `${startKey} → ${endKey}` : (endKey || startKey || '—');
				pillHost.createSpan({ text: spanMeta, cls: 'bc-subbar-meta' });
			}
		};

		type DiaryEventStream = ReturnType<typeof buildDiaryEventStream>;
		let cachedStreamKey = '';
		let cachedStream: DiaryEventStream | null = null;
		const getStream = (): DiaryEventStream => {
			const key = `${this.timelineMode}|${this.sortMode}`;
			if (!cachedStream || cachedStreamKey !== key) {
				cachedStreamKey = key;
				cachedStream = buildDiaryEventStream(parsed, this.timelineMode, this.sortMode);
			}
			return cachedStream;
		};

		const rebuildYearDropdown = (stream: DiaryEventStream) => {
			yearHost.empty();
			const { events, yearCounts } = stream;
			const years = [...yearCounts.keys()].sort((a, b) => b - a);
			if (this.selectedYear !== 'all' && !yearCounts.has(this.selectedYear)) {
				this.selectedYear = 'all';
				this.selectedMonth = null;
			}
			if (years.length <= 1) return;

			createEditorialDropdown({
				parent: yearHost,
				align: 'right',
				minWidth: '108px',
				mono: true,
				value: String(this.selectedYear),
				options: [
					{ value: 'all', label: t('diary_all_years'), meta: String(events.length) },
					...years.map(y => ({ value: String(y), label: String(y), meta: String(yearCounts.get(y) ?? 0) })),
				],
				onChange: (val) => {
					this.selectedYear = val === 'all' ? 'all' : Number(val);
					this.selectedMonth = null;
					this.currentPage = 1;
					rebuildAll();
				},
			});
		};

		const renderBody = (precomputed?: DiaryEventStream) => {
			this.clearObservers();
			ledgerHost.empty();
			renderFilterPill();

			const { inProgress: rawInProg, events: rawEvents } = precomputed ?? getStream();
			const q = this.searchQuery.trim().toLowerCase();
			const inProgress = q ? rawInProg.filter(p => p.haystack.includes(q)) : rawInProg;
			const visibleEvents = rawEvents.filter(ev => {
				if (this.selectedYear !== 'all' && ev.anchorDate.getUTCFullYear() !== this.selectedYear) return false;
				if (this.selectedMonth !== null && (ev.anchorDate.getUTCMonth() + 1) !== this.selectedMonth) return false;
				return !q || ev.haystack.includes(q);
			});

			const isPaginated = settings.listNavigationMode === 'pagination';
			const pageSize = Math.max(1, Math.floor(settings.listPageSize ?? 48));
			if (isPaginated) {
				const totalPages = Math.max(1, Math.ceil(visibleEvents.length / pageSize));
				this.currentPage = Math.max(1, Math.min(this.currentPage, totalPages));
			}

			const onThisDayRes = (!q && this.selectedYear === 'all' && this.selectedMonth === null && (!isPaginated || this.currentPage === 1))
				? resolveOnThisDay({ space, records, dateField: endKey || startKey || space.roles.primaryDate, today })
				: { field: undefined, hits: [] };

			const hasInProgBand = showInProgress && this.selectedYear === 'all' && this.selectedMonth === null && inProgress.length > 0 && this.timelineMode !== 'started';
			const showInProgBand = hasInProgBand && (!isPaginated || this.currentPage === 1);
			if (!hasInProgBand && !visibleEvents.length && !onThisDayRes.hits.length) {
				ledgerHost.createDiv('bc-empty-state').createDiv({ text: t('empty_diary'), cls: 'bc-empty-desc' });
				return;
			}

			const seen = new Set<string>();
			const allOrdered: VaultRecord[] = [];
			const pushRec = (r: VaultRecord) => { if (!seen.has(r.filePath)) { seen.add(r.filePath); allOrdered.push(r); } };
			if (hasInProgBand) inProgress.forEach(x => pushRec(x.rec));
			visibleEvents.forEach(x => pushRec(x.rec));

			if (onThisDayRes.hits.length > 0) {
				renderDiaryOnThisDaySection({
					parent: ledgerHost,
					layout,
					space,
					spaceIndex,
					hits: onThisDayRes.hits,
					dateField: onThisDayRes.field,
					coverKey,
					collapsed: this.onThisDayCollapsed,
					today,
					ledgerGridTemplate,
					hasSpanCol,
					hasRatingCol,
					columns,
					showAllOnThisDay: this.showAllOnThisDay,
					onExpandAllOnThisDay: () => {
						this.showAllOnThisDay = true;
						renderBody(precomputed ?? getStream());
					},
					onFilterMonth: (yr, mo) => {
						this.selectedYear = yr;
						this.selectedMonth = mo;
						this.currentPage = 1;
						rebuildAll();
					},
					onFilterYear: (yr) => {
						this.selectedYear = yr;
						this.selectedMonth = null;
						this.currentPage = 1;
						rebuildAll();
					},
					onToggleCollapse: () => {
						this.onThisDayCollapsed = !this.onThisDayCollapsed;
						renderBody(precomputed ?? getStream());
					},
					onOpenInspector: this.cb.onOpenInspector,
				});
			}

			if (showInProgBand) {
				renderDiaryInProgressSection({
					parent: ledgerHost,
					space,
					spaceIndex,
					inProgress,
					allOrdered,
					coverKey,
					showAllInProgress: this.showAllInProgress,
					fmtShort,
					today,
					onOpenInspector: this.cb.onOpenInspector,
					onExpandAll: () => { this.showAllInProgress = true; renderBody(); },
				});
			}
			if (!visibleEvents.length) return;

			const activeEvents = isPaginated
				? visibleEvents.slice((this.currentPage - 1) * pageSize, this.currentPage * pageSize)
				: visibleEvents;

			const appendBottomPagination = () => {
				if (!isPaginated) return;
				renderPaginationBar({
					parent: ledgerHost,
					currentPage: this.currentPage,
					totalItems: visibleEvents.length,
					pageSize,
					onPageChange: (nextPage) => {
						this.currentPage = nextPage;
						renderBody(precomputed ?? getStream());
						const scroller = ledgerHost.closest('.bc-workspace');
						if (scroller) scroller.scrollTop = 0;
					},
				});
			};

			if (layout === 'posters') {
				renderDiaryPosterView({
					parent: ledgerHost,
					space,
					spaceIndex,
					events: activeEvents,
					allOrdered,
					sortMode: this.sortMode,
					registerObserver: (obs) => this.observers.push(obs),
					onFilterMonth: (yr, mo) => {
						if (this.selectedYear === yr && this.selectedMonth === mo) this.selectedMonth = null;
						else { this.selectedYear = yr; this.selectedMonth = mo; }
						this.currentPage = 1;
						rebuildAll();
					},
					onFilterYear: (yr) => {
						if (this.selectedYear === yr && this.selectedMonth === null) this.selectedYear = 'all';
						else { this.selectedYear = yr; this.selectedMonth = null; }
						this.currentPage = 1;
						rebuildAll();
					},
					onOpenInspector: this.cb.onOpenInspector,
				});
				appendBottomPagination();
				return;
			}

			// Classic Editorial Ledger (Letterboxd-style + 5★ Rating column)
			const ledgerWrap = ledgerHost.createDiv('bc-diary-ledger-scroll bc-scroll');
			const ledger = ledgerWrap.createDiv('bc-diary-ledger');

			const headRow = ledger.createDiv('bc-diary-ledger-head');
			headRow.style.gridTemplateColumns = ledgerGridTemplate;
			headRow.createDiv({ text: t('diary_col_month'), cls: 'bc-diary-lh-cell' });
			headRow.createDiv({ text: t('diary_col_day'), cls: 'bc-diary-lh-cell bc-diary-lh-center' });
			headRow.createDiv({ text: t('diary_col_entry'), cls: 'bc-diary-lh-cell' });
			if (hasSpanCol) headRow.createDiv({ text: t('diary_col_span'), cls: 'bc-diary-lh-cell' });
			if (hasRatingCol) headRow.createDiv({ text: t('hist_col_rating'), cls: 'bc-diary-lh-cell' });
			for (const col of columns) {
				const alignCls = col.type === 'number' ? 'bc-diary-lh-right' : col.type === 'boolean' ? 'bc-diary-lh-center' : '';
				headRow.createDiv({ text: col.key, cls: `bc-diary-lh-cell ${alignCls}` });
			}
			headRow.createDiv({ cls: 'bc-diary-lh-cell' });

			const rowsHost = ledger.createDiv('bc-diary-ledger-rows');
			let lastRenderedYm = '';
			const forceStampEveryRow = this.sortMode === 'rating-desc' || this.sortMode === 'rating-asc';

			const renderLedgerRange = (sourceEvents: typeof visibleEvents, startIdx: number, endIdx: number) => {
				const frag = doc.createDocumentFragment();
				for (let i = startIdx; i < endIdx; i++) {
					const ev = sourceEvents[i];
					const yr = ev.anchorDate.getUTCFullYear();
					const mo = ev.anchorDate.getUTCMonth() + 1;
					const ym = `${yr}-${String(mo).padStart(2, '0')}`;
					const isNewMonth = forceStampEveryRow || ym !== lastRenderedYm;
					lastRenderedYm = ym;

					const row = doc.createElement('div');
					row.className = `bc-diary-ledger-row ${!forceStampEveryRow && isNewMonth && i > 0 ? 'bc-diary-month-break' : ''}`;
					row.style.gridTemplateColumns = ledgerGridTemplate;
					row.onclick = () => this.cb.onOpenInspector(space, allOrdered, ev.rec.filePath);

					// 1. Clickable MONTH / YEAR Archival Stamp
					const monthCell = doc.createElement('div');
					monthCell.className = 'bc-diary-month-cell';
					if (isNewMonth) {
						const stamp = doc.createElement('div');
						stamp.className = 'bc-diary-stamp';

						const moBtn = doc.createElement('button');
						moBtn.type = 'button';
						moBtn.className = 'bc-diary-stamp-mo';
						moBtn.textContent = monthsShort[mo - 1].toUpperCase();
						moBtn.title = t('diary_filter_month_tip', { month: monthsShort[mo - 1], year: yr });
						moBtn.dataset.active = String(this.selectedYear === yr && this.selectedMonth === mo);
						moBtn.onclick = (e) => {
							e.stopPropagation();
							if (this.selectedYear === yr && this.selectedMonth === mo) this.selectedMonth = null;
							else { this.selectedYear = yr; this.selectedMonth = mo; }
							this.currentPage = 1;
							rebuildAll();
						};

						const yrBtn = doc.createElement('button');
						yrBtn.type = 'button';
						yrBtn.className = 'bc-diary-stamp-yr';
						yrBtn.textContent = String(yr);
						yrBtn.title = t('diary_filter_year_tip', { year: yr });
						yrBtn.dataset.active = String(this.selectedYear === yr && this.selectedMonth === null);
						yrBtn.onclick = (e) => {
							e.stopPropagation();
							if (this.selectedYear === yr && this.selectedMonth === null) this.selectedYear = 'all';
							else { this.selectedYear = yr; this.selectedMonth = null; }
							this.currentPage = 1;
							rebuildAll();
						};

						stamp.appendChild(moBtn);
						stamp.appendChild(yrBtn);
						monthCell.appendChild(stamp);
					}
					row.appendChild(monthCell);

					// 2. DAY + Weekday
					const dayCell = doc.createElement('div');
					dayCell.className = 'bc-diary-day-cell';
					const dayBig = doc.createElement('div');
					dayBig.className = 'bc-diary-day-num';
					dayBig.textContent = String(ev.anchorDate.getUTCDate()).padStart(2, '0');
					const wk = doc.createElement('div');
					wk.className = 'bc-diary-day-wk';
					wk.textContent = daysShort[getIsoWeekdayIndex(ev.anchorDate)];
					dayCell.appendChild(dayBig);
					dayCell.appendChild(wk);
					row.appendChild(dayCell);

					// 3. ENTRY
					const entryCell = doc.createElement('div');
					entryCell.className = 'bc-diary-entry-cell';
					if (coverKey) {
						const src = spaceIndex.resolveImageSrc(ev.rec.fields[coverKey]);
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
					ttl.textContent = ev.rec.title;
					ttl.title = ev.rec.title;
					titleWrap.appendChild(ttl);
					if (this.timelineMode === 'both') {
						const badge = doc.createElement('span');
						badge.className = ev.kind === 'start' ? 'bc-diary-kind-start' : 'bc-diary-kind-end';
						badge.style.cssText = 'display:inline-flex;align-items:center;gap:3px;';
						createIcon(badge, ev.kind === 'start' ? 'play' : 'check', 10);
						const bTxt = doc.createElement('span');
						bTxt.textContent = ev.kind === 'start' ? t('diary_started_badge') : t('diary_finished_badge');
						badge.appendChild(bTxt);
						titleWrap.appendChild(badge);
					}
					entryCell.appendChild(titleWrap);
					row.appendChild(entryCell);

					// 4. SPAN Column
					if (hasSpanCol) {
						const spanCell = doc.createElement('div');
						spanCell.className = 'bc-diary-span-cell';
						const sTxt = doc.createElement('span');
						sTxt.className = 'bc-diary-span-text';
						if (ev.start && ev.end) {
							sTxt.textContent = `${fmtShort(ev.start)} → ${fmtShort(ev.end)}`;
							spanCell.appendChild(sTxt);
							if (ev.durationDays) {
								const dur = doc.createElement('span');
								dur.className = 'bc-diary-dur-pill';
								dur.textContent = `${ev.durationDays}${t('unit_day_short')}`;
								spanCell.appendChild(dur);
							}
						} else if (ev.start) {
							sTxt.textContent = `${fmtShort(ev.start)} → …`;
							spanCell.appendChild(sTxt);
							const act = doc.createElement('span');
							act.className = 'bc-diary-dur-pill';
							act.textContent = t('diary_day_n', { n: daysBetweenInclusive(ev.start, today) });
							spanCell.appendChild(act);
						} else {
							sTxt.textContent = formatDateUTC(ev.anchorDate);
							spanCell.appendChild(sTxt);
						}
						row.appendChild(spanCell);
					}

					// 5. Dynamic 5★ Rating Column
					if (hasRatingCol) {
						const rCell = doc.createElement('div');
						rCell.className = 'bc-diary-rating-cell';
						appendStarRating(rCell, ev.ratingRaw, ratingScale, 12);
						row.appendChild(rCell);
					}

					columns.forEach((col, cIdx) => appendDiaryTypedCell(row, col, ev.colRawValues[cIdx]));

					// Open in Vault hover action
					const actCell = doc.createElement('div');
					actCell.className = 'bc-diary-act-cell';
					const openBtn = doc.createElement('button');
					openBtn.type = 'button';
					openBtn.className = 'bc-diary-open-btn';
					createIcon(openBtn, 'arrow-up-right', 13);
					openBtn.title = t('inspector_open');
					openBtn.onclick = (e) => { e.stopPropagation(); this.cb.onOpenFile(ev.rec.filePath); };
					actCell.appendChild(openBtn);
					row.appendChild(actCell);

					frag.appendChild(row);
				}
				rowsHost.appendChild(frag);
			};

			if (isPaginated) {
				renderLedgerRange(activeEvents, 0, activeEvents.length);
				appendBottomPagination();
			} else {
				attachBatchLoader({
					parent: ledgerHost,
					total: visibleEvents.length,
					batchSize: DIARY_BATCH_SIZE,
					rootMargin: '360px',
					registerObserver: (obs) => this.observers.push(obs),
					onRenderBatch: (startIdx, endIdx) => renderLedgerRange(visibleEvents, startIdx, endIdx),
				});
			}
		};

		const rebuildAll = () => {
			const stream = getStream();
			rebuildYearDropdown(stream);
			renderBody(stream);
		};
		rebuildAll();
	}
}
