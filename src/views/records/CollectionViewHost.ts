import type {
	BeaconSettings,
	DrilldownFilter,
	FilterGroup,
	PropertyDescriptor,
	SavedBaseView,
	SpaceConfig,
	VaultRecord,
} from '../../types';
import type { SpaceIndex } from '../../core/SpaceIndex';
import { QueryEngine, cloneFilterGroup, getRecordSearchHaystack } from '../../core/QueryEngine';
import { FormulaEngine } from '../../core/FormulaEngine';
import { resolvePropertyFormat } from '../../core/NumberFormat';
import { uid } from '../../core/utils';
import { createDefaultBaseView } from '../../settings/SettingsRenderer';
import {
	attachBatchLoader,
	createEditorialSegmented,
	createIcon,
	renderPaginationBar,
	setButtonContent,
	setLucideIcon,
} from '../../ui/primitives';
import { applyPosterDisplayVars } from '../../ui/primitives/PosterDisplayPopover';
import { renderViewSwitcherButton } from './RecordsViewConfig';
import {
	renderFilterPopoverButton,
	renderGroupPopoverButton,
	renderPropertiesPopoverButton,
	renderSortPopoverButton,
} from './RecordsToolbarPopovers';
import { formatRecordCellValue } from './RecordsRenderer';
import { t, type I18nKey } from '../../i18n';

export interface CollectionScopeOption {
	value: string;
	label: string;
}

export interface CollectionExtraSortOption {
	id: string;
	label: string;
	compare: (a: VaultRecord, b: VaultRecord) => number;
}

export interface CollectionExtraTableColumn {
	id: string;
	label: string;
	numeric?: boolean;
	render: (td: HTMLElement, rec: VaultRecord) => void;
}

export interface SharedCollectionViewOptions {
	container: HTMLElement;
	studioRoot: HTMLElement;
	space: SpaceConfig;
	records: VaultRecord[];
	schema: PropertyDescriptor[];
	/** Persistent saved views array owned by the addon (uses Beacon's SavedBaseView schema). */
	savedViews: SavedBaseView[];
	/** Optional persistent "All views" FilterGroup owned by this addon view (isolated from Space Library's globalFilters). */
	globalFilters?: FilterGroup;
	activeViewId?: string;
	onSelectViewId: (viewId: string) => void;
	onSave: () => Promise<void>;
	onOpenInspector: (filePath: string, poolPaths: string[]) => void;

	/** Optional addon-specific scope chips on the left of the toolbar (e.g. All | On Sale | ATL). */
	scopes?: CollectionScopeOption[];
	activeScope?: string;
	onScopeChange?: (scope: string) => void;

	/** Optional addon pre-filter applied after SavedBaseView filters (e.g. scope/budget). */
	filterVisible?: (records: VaultRecord[]) => VaultRecord[];

	/** Optional extra sort options rendered via a compact sort picker or overriding default order. */
	extraSorts?: CollectionExtraSortOption[];
	activeExtraSortId?: string;
	onExtraSortChange?: (id: string) => void;

	/** Optional extra summary text appended next to result count (e.g. " · $4,938.59"). */
	extraMetaText?: (visible: VaultRecord[]) => string;

	/** Optional buttons added on the right of the toolbar before Sort/Group/Filter/Properties. */
	renderToolbarActions?: (rightEl: HTMLElement, triggerRefresh: () => void) => void;

	/** Optional persistent bar mounted ONCE below the toolbar; may return an updater invoked on every filter/sort change. */
	mountBelowToolbar?: (hostEl: HTMLElement, triggerRefresh: () => void) => ((visible: VaultRecord[]) => void) | void;

	/** Optional cover overlay badge/stamp on Cards layout. */
	renderCardOverlay?: (mediaEl: HTMLElement, rec: VaultRecord) => void;

	/** Optional addon-specific highlight state on Cards/Table rows. */
	isCardHighlighted?: (rec: VaultRecord) => boolean;

	/** Optional custom footer rows rendered under the card title before visibleProperties. */
	renderCardFooter?: (bodyEl: HTMLElement, rec: VaultRecord) => void;

	/** Optional extra table columns placed right after Title in Table layout. */
	extraTableColumns?: CollectionExtraTableColumn[];

	/** Optional transient drilldown filter (e.g. from Stats widgets or Index Strip metrics). */
	drilldownFilter?: DrilldownFilter | null;
	onClearDrilldown?: () => void;

	/** Optional empty state message when no records match. */
	emptyText?: string;
}

/**
 * Reusable Beacon Library-Parity Collection View Host exposed via `api.ui.renderCollectionView`.
 * Gives any Beacon Addon the exact Library experience (Saved Views, inline Display sliders,
 * Sort, Group, Filter, Properties, Search, Pagination/Scroll, Cards + Table) with zero code duplication.
 */
export function renderSharedCollectionView(
	hostDeps: {
		settings: BeaconSettings;
		spaceIndex: SpaceIndex;
	},
	opts: SharedCollectionViewOptions,
): () => void {
	const { settings, spaceIndex } = hostDeps;
	const { container, space, records, schema } = opts;

	let searchQuery = '';
	let currentPage = 1;
	let lastScopeKey = '';
	let searchRaf: number | null = null;
	const collapsedGroups = new Set<string>();
	let observers: IntersectionObserver[] = [];
	const win = container.ownerDocument.defaultView ?? window;
	type DrilldownWithGroups = DrilldownFilter & { groups?: FilterGroup[] };
	let activeDrill: DrilldownWithGroups | null = opts.drilldownFilter
		? {
			rules: opts.drilldownFilter.rules.map(r => ({ ...r })),
			...((opts.drilldownFilter as DrilldownWithGroups).groups?.length
				? { groups: (opts.drilldownFilter as DrilldownWithGroups).groups!.map(g => cloneFilterGroup(g)) }
				: {}),
			label: opts.drilldownFilter.label,
		}
		: null;

	const clearObservers = () => {
		for (const obs of observers) obs.disconnect();
		observers = [];
	};

	const cleanup = () => {
		clearObservers();
		if (searchRaf !== null) {
			win.cancelAnimationFrame(searchRaf);
			searchRaf = null;
		}
	};

	let currentActiveViewId = opts.activeViewId;

	const ensureViews = (): SavedBaseView => {
		if (!opts.savedViews.length) {
			opts.savedViews.push(createDefaultBaseView(t('rec_view_all'), space.roles.coverImage ?? ''));
		}
		const active = opts.savedViews.find(v => v.id === currentActiveViewId) ?? opts.savedViews[0];
		if (active.id !== currentActiveViewId) {
			currentActiveViewId = active.id;
			opts.onSelectViewId(active.id);
		}
		if (!active.propertiesInitialized && !active.visibleProperties.length) {
			active.propertiesInitialized = true;
		}
		return active;
	};

	// Virtual Space proxy so Beacon's native RecordsViewConfig / RecordsToolbarPopovers edit addon's savedViews & globalFilters cleanly!
	const makeProxySpace = (activeView: SavedBaseView): SpaceConfig => ({
		...space,
		baseViews: opts.savedViews,
		activeBaseViewId: activeView.id,
		globalFilters: opts.globalFilters ?? { logic: 'and', rules: [] },
	});

	const renderAll = () => {
		clearObservers();
		container.empty();

		const activeView = ensureViews();
		const proxySpace = makeProxySpace(activeView);
		const syncProxyBack = () => {
			if (proxySpace.baseViews !== opts.savedViews) {
				opts.savedViews.splice(0, opts.savedViews.length, ...proxySpace.baseViews);
				proxySpace.baseViews = opts.savedViews;
			}
			if (proxySpace.activeBaseViewId && proxySpace.activeBaseViewId !== currentActiveViewId) {
				currentActiveViewId = proxySpace.activeBaseViewId;
				opts.onSelectViewId(currentActiveViewId);
			}
		};

		const toolbar = container.createDiv('bc-bases-toolbar');
		const left = toolbar.createDiv('bc-bases-left');
		const right = toolbar.createDiv('bc-bases-right');

		const belowToolbarHost = container.createDiv('bc-addon-below-toolbar');
		const resultsHost = container.createDiv('bc-records-results');

		const applyLiveCardVars = (cardSize: number, aspectRatio: number, imageFit?: 'cover' | 'contain') => {
			applyPosterDisplayVars(
				resultsHost,
				'card',
				{
					cardSize,
					aspectRatio: Math.max(0.4, aspectRatio || 1.35),
					imageFit: imageFit ?? activeView.imageFit ?? 'cover',
				},
				{
					width: '--bc-card-min',
					ratio: '--bc-card-aspect',
					fit: '--bc-card-fit',
				},
			);
		};
		applyLiveCardVars(activeView.cardSize || 168, activeView.aspectRatio || 1.35, activeView.imageFit || 'cover');

		const saveAndRedraw = async () => {
			syncProxyBack();
			await opts.onSave();
			renderAll();
		};

		// Left 1: Native Beacon Saved Views + Inline Display switcher!
		renderViewSwitcherButton({
			parent: left,
			space: proxySpace,
			activeView,
			schema,
			onSave: async () => { syncProxyBack(); await opts.onSave(); },
			onLiveCardStyle: applyLiveCardVars,
			rerender: () => { syncProxyBack(); renderAll(); },
		});

		// Left 2: Optional addon scope pills (e.g. All | On Sale | ≥50% | ATL | Target)
		if (opts.scopes?.length && opts.onScopeChange) {
			createEditorialSegmented<string>({
				parent: left,
				value: opts.activeScope ?? opts.scopes[0].value,
				options: opts.scopes,
				onChange: (next) => {
					opts.onScopeChange?.(next);
					currentPage = 1;
					paintResults();
				},
			});
		}

		const countEl = left.createSpan({ cls: 'bc-mono' });
		countEl.style.cssText = 'font-size:12px;color:var(--bc-ink-faint);margin-left:6px;white-space:nowrap;';

		const hasTransientFilter = Boolean(
			activeDrill && (activeDrill.rules.length > 0 || (activeDrill.groups?.length ?? 0) > 0),
		);
		const hasActiveViewFilters =
			activeView.filters.rules.length > 0 || (activeView.filters.groups?.length ?? 0) > 0;

		if (hasTransientFilter && activeDrill) {
			const pill = left.createEl('button', { type: 'button', cls: 'bc-btn bc-btn-ghost bc-mono' });
			pill.dataset.signal = 'true';
			const text = activeDrill.label
				|| activeDrill.rules
					.map(r => `${r.property} ${t(`op_${r.operator}` as I18nKey)}${r.value ? ` ${r.value}` : ''}`)
					.join(' & ');
			pill.createSpan({ text });
			createIcon(pill, 'x', 12);
			pill.onclick = () => {
				activeDrill = null;
				currentPage = 1;
				opts.onClearDrilldown?.();
				renderAll();
			};

			const saveDrillBtn = left.createEl('button', { type: 'button', cls: 'bc-btn bc-mono' });
			setButtonContent(saveDrillBtn, 'bookmark-plus', t('rec_save_drill_view'), 13);
			saveDrillBtn.style.cssText = 'height:26px;min-height:26px;font-size:11px;color:var(--bc-accent);border-color:var(--bc-accent);';
			saveDrillBtn.onclick = async () => {
				const drill = activeDrill;
				if (!drill) return;
				const clonedRules = drill.rules.map(r => ({ ...r, id: uid('f') }));
				const mergedGroups: FilterGroup[] = [
					...(hasActiveViewFilters ? [cloneFilterGroup(activeView.filters, true)] : []),
					...(drill.groups?.map(g => cloneFilterGroup(g, true)) ?? []),
				];
				const newView: SavedBaseView = {
					...activeView,
					id: uid('view'),
					name: (drill.label || text || `${t('rec_view_default')} ${opts.savedViews.length + 1}`).slice(0, 48),
					sorts: activeView.sorts.map(s => ({ ...s, id: uid('s') })),
					groupBy: activeView.groupBy ? { ...activeView.groupBy } : undefined,
					filters: {
						logic: 'and',
						rules: clonedRules,
						...(mergedGroups.length ? { groups: mergedGroups } : {}),
					},
					visibleProperties: [...activeView.visibleProperties],
					propertiesInitialized: activeView.propertiesInitialized ?? true,
					summaries: activeView.summaries ? { ...activeView.summaries } : {},
				};
				opts.savedViews.push(newView);
				currentActiveViewId = newView.id;
				opts.onSelectViewId(newView.id);
				activeDrill = null;
				currentPage = 1;
				opts.onClearDrilldown?.();
				await opts.onSave();
				renderAll();
			};
		}

		const effectiveViewFilters: FilterGroup = hasTransientFilter && activeDrill
			? {
				logic: 'and',
				rules: [...activeDrill.rules],
				groups: [
					...(hasActiveViewFilters ? [activeView.filters] : []),
					...(activeDrill.groups ?? []),
				],
			}
			: activeView.filters;

		const computeVisible = (): VaultRecord[] => {
			let list = QueryEngine.filterRecords(records, {
				globalFilters: opts.globalFilters,
				viewFilters: effectiveViewFilters,
				formulas: space.formulas,
			});
			if (opts.filterVisible) list = opts.filterVisible(list);
			const q = searchQuery.trim().toLowerCase();
			if (q) list = list.filter(r => getRecordSearchHaystack(r).includes(q));

			if (activeView.sorts.length > 0) {
				list = QueryEngine.sortRecords(list, activeView.sorts, space.formulas);
			} else if (opts.extraSorts?.length && opts.activeExtraSortId) {
				const extra = opts.extraSorts.find(s => s.id === opts.activeExtraSortId);
				if (extra) list = [...list].sort(extra.compare);
			}
			return list;
		};

		let updateBelowToolbar: ((visible: VaultRecord[]) => void) | null = null;

		const paintResults = () => {
			clearObservers();
			const visible = computeVisible();
			const extraMeta = opts.extraMetaText ? opts.extraMetaText(visible) : '';
			countEl.setText(`${t('results_count', { count: visible.length })}${extraMeta}`);
			updateBelowToolbar?.(visible);

			resultsHost.empty();
			if (!visible.length) {
				resultsHost.createDiv('bc-empty-state').createDiv({
					text: opts.emptyText ?? t('empty_records'),
					cls: 'bc-empty-desc',
				});
				return;
			}

			const scopeKey = [
				activeView.id,
				activeView.layout,
				activeView.groupBy?.property ?? '',
				opts.activeScope ?? '',
				JSON.stringify(opts.globalFilters ?? null),
				JSON.stringify(activeView.filters),
				searchQuery,
				settings.listNavigationMode ?? 'scroll',
				settings.listPageSize ?? 48,
			].join('|');
			if (scopeKey !== lastScopeKey) {
				lastScopeKey = scopeKey;
				currentPage = 1;
			}

			const usePagination = settings.listNavigationMode === 'pagination';
			const pageSize = Math.max(12, settings.listPageSize ?? 48);
			const totalPages = Math.max(1, Math.ceil(visible.length / pageSize));
			if (currentPage > totalPages) currentPage = totalPages;
			const pageSlice = usePagination
				? visible.slice((currentPage - 1) * pageSize, currentPage * pageSize)
				: visible;

			const poolPaths = visible.map(r => r.filePath);
			const groups = QueryEngine.groupRecords(pageSlice, activeView.groupBy, t('base_empty_group'), space.formulas);
			const isGrouped = Boolean(activeView.groupBy?.property);
			const listWrap = resultsHost.createDiv(isGrouped ? 'bc-group-list' : '');
			const regObs = (obs: IntersectionObserver) => observers.push(obs);

			const renderItemsInto = (target: HTMLElement, items: VaultRecord[]) => {
				if (activeView.layout === 'table') {
					renderAddonTable(target, items, activeView, poolPaths, regObs);
				} else {
					renderAddonCards(target, items, activeView, poolPaths, regObs);
				}
			};

			for (const grp of groups) {
				const sec = listWrap.createDiv('bc-group-section');
				const grpKey = `${activeView.id}|${activeView.groupBy?.property ?? ''}|${grp.key}`;
				const grpBody = document.createElement('div');

				if (isGrouped) {
					let collapsed = collapsedGroups.has(grpKey);
					const gh = sec.createEl('button', { type: 'button', cls: 'bc-group-header' });
					gh.dataset.collapsed = String(collapsed);
					const titleWrap = gh.createDiv('bc-group-title-wrap');
					const chev = createIcon(titleWrap, collapsed ? 'chevron-right' : 'chevron-down', 13, 'bc-group-chev');
					titleWrap.createSpan({ text: grp.key, cls: 'bc-display' }).style.cssText = 'font-size:15px;color:var(--bc-ink);';
					gh.createSpan({ text: String(grp.records.length), cls: 'bc-mono' }).style.cssText = 'font-size:11px;color:var(--bc-ink-faint);';
					gh.onclick = () => {
						collapsed = !collapsed;
						if (collapsed) collapsedGroups.add(grpKey);
						else collapsedGroups.delete(grpKey);
						gh.dataset.collapsed = String(collapsed);
						setLucideIcon(chev, collapsed ? 'chevron-right' : 'chevron-down', 13);
						if (collapsed) grpBody.empty();
						else renderItemsInto(grpBody, grp.records);
					};
					sec.appendChild(grpBody);
					if (!collapsed) renderItemsInto(grpBody, grp.records);
				} else {
					sec.appendChild(grpBody);
					renderItemsInto(grpBody, grp.records);
				}
			}

			if (usePagination && totalPages > 1) {
				renderPaginationBar({
					parent: resultsHost,
					currentPage,
					totalItems: visible.length,
					pageSize,
					onPageChange: (nextPage) => {
						currentPage = nextPage;
						paintResults();
						const ws = container.closest('.bc-workspace');
						if (ws) ws.scrollTop = 0;
					},
				});
			}
		};

		const renderAddonCards = (
			parentEl: HTMLElement,
			items: VaultRecord[],
			view: SavedBaseView,
			poolPaths: string[],
			regObs: (obs: IntersectionObserver) => void,
		) => {
			const grid = parentEl.createDiv('bc-cards-grid');
			const imgProp = view.imageProperty || space.roles.coverImage || '';
			const extraProps = (view.visibleProperties ?? []).filter(k => k && k !== imgProp);

			attachBatchLoader({
				parent: parentEl,
				total: items.length,
				batchSize: 48,
				registerObserver: regObs,
				onRenderBatch: (start, end) => {
					for (let i = start; i < end; i++) {
						const rec = items[i];
						const card = grid.createDiv('bc-card');
						if (opts.isCardHighlighted?.(rec)) card.dataset.highlighted = 'true';
						card.onclick = () => opts.onOpenInspector(rec.filePath, poolPaths);

						const media = card.createDiv('bc-card-media');
						const rawImg = imgProp ? FormulaEngine.getRecordValue(rec, imgProp, space.formulas) : null;
						const src = rawImg ? spaceIndex.resolveImageSrc(rawImg) : null;
						if (src) {
							media.createEl('img', { attr: { src, alt: rec.title, loading: 'lazy', decoding: 'async' } });
						} else {
							const ph = media.createDiv('bc-card-placeholder');
							createIcon(ph, 'image', 20);
						}
						opts.renderCardOverlay?.(media, rec);

						const body = card.createDiv('bc-card-body');
						body.createDiv({ text: rec.title, cls: 'bc-card-title', attr: { title: rec.title } });

						opts.renderCardFooter?.(body, rec);

						for (const pKey of extraProps) {
							const val = FormulaEngine.getRecordValue(rec, pKey, space.formulas);
							const fmt = resolvePropertyFormat(space, pKey);
							const textVal = formatRecordCellValue(val, fmt);
							if (!textVal || textVal === '—') continue;
							const propRow = body.createDiv('bc-card-prop-row');
							propRow.createSpan({ text: pKey, cls: 'bc-card-prop-k' });
							propRow.createSpan({ text: textVal, cls: 'bc-card-prop-v', attr: { title: textVal } });
						}
					}
				},
			});
		};

		const renderAddonTable = (
			parentEl: HTMLElement,
			items: VaultRecord[],
			view: SavedBaseView,
			poolPaths: string[],
			regObs: (obs: IntersectionObserver) => void,
		) => {
			const wrap = parentEl.createDiv('bc-table-wrap');
			const table = wrap.createEl('table', { cls: 'bc-table' });
			const extraCols = opts.extraTableColumns ?? [];
			const visibleProps = (view.visibleProperties ?? []).filter(Boolean);

			const thead = table.createEl('thead');
			const hr = thead.createEl('tr');
			hr.createEl('th', { text: t('wb_title') });
			for (const c of extraCols) {
				hr.createEl('th', { text: c.label, cls: c.numeric ? 'bc-num' : '' });
			}
			for (const p of visibleProps) {
				hr.createEl('th', { text: p });
			}

			const tbody = table.createEl('tbody');
			attachBatchLoader({
				parent: parentEl,
				total: items.length,
				batchSize: 60,
				registerObserver: regObs,
				onRenderBatch: (start, end) => {
					for (let i = start; i < end; i++) {
						const rec = items[i];
						const tr = tbody.createEl('tr');
						if (opts.isCardHighlighted?.(rec)) tr.dataset.highlighted = 'true';
						tr.onclick = () => opts.onOpenInspector(rec.filePath, poolPaths);

						const titleTd = tr.createEl('td');
						titleTd.style.cssText = 'color:var(--bc-ink);font-family:var(--bc-font-display);font-size:13.5px;';
						titleTd.setText(rec.title);

						for (const c of extraCols) {
							const td = tr.createEl('td', { cls: c.numeric ? 'bc-num bc-mono' : 'bc-mono' });
							c.render(td, rec);
						}
						for (const p of visibleProps) {
							const raw = FormulaEngine.getRecordValue(rec, p, space.formulas);
							const fmt = resolvePropertyFormat(space, p);
							tr.createEl('td', { cls: 'bc-mono', text: formatRecordCellValue(raw, fmt) });
						}
					}
				},
			});
		};

		// Right Toolbar: Addon Actions + Beacon Native Sort / Group / Filter / Properties / Search
		if (opts.renderToolbarActions) {
			opts.renderToolbarActions(right, paintResults);
		}

		renderSortPopoverButton(right, activeView, schema, saveAndRedraw);
		renderGroupPopoverButton(right, activeView, schema, saveAndRedraw);
		renderFilterPopoverButton(right, proxySpace, activeView, schema, records, saveAndRedraw, {
			hideGlobalFilters: !opts.globalFilters,
		});
		renderPropertiesPopoverButton({
			parent: right,
			studioRoot: opts.studioRoot,
			space: proxySpace,
			view: activeView,
			schema,
			sampleRecord: records[0],
			onChanged: saveAndRedraw,
		});

		const searchIn = right.createEl('input', {
			type: 'text',
			cls: 'bc-input bc-rec-search',
			placeholder: t('base_search'),
			value: searchQuery,
		});
		searchIn.oninput = () => {
			searchQuery = searchIn.value;
			if (searchRaf !== null) win.cancelAnimationFrame(searchRaf);
			searchRaf = win.requestAnimationFrame(() => {
				searchRaf = null;
				paintResults();
			});
		};

		if (opts.mountBelowToolbar) {
			const updater = opts.mountBelowToolbar(belowToolbarHost, paintResults);
			if (typeof updater === 'function') updateBelowToolbar = updater;
		}

		paintResults();
	};

	renderAll();
	return cleanup;
}
