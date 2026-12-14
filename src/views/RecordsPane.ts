import { Notice, TFile, type App } from 'obsidian';
import type { BeaconSettings, DrilldownFilter, FilterGroup, FilterOperator, PropertyType, SavedBaseView, SpaceConfig, TableSummaryType, VaultRecord } from '../types';
import type { SpaceIndex } from '../core/SpaceIndex';
import { QueryEngine, cloneFilterGroup, getRecordSearchHaystack } from '../core/QueryEngine';
import { uid } from '../core/utils';
import { createDefaultBaseView } from '../settings/SettingsRenderer';
import {
	createIcon,
	renderPaginationBar,
	setButtonContent,
	setLucideIcon,
} from '../ui/primitives';
import { applyPosterDisplayVars } from '../ui/primitives/PosterDisplayPopover';
import { t, type I18nKey } from '../i18n';
import {
	isWritableField,
	renderCardsGrid,
	renderRuledTable,
} from './records/RecordsRenderer';
import { renderViewSwitcherButton } from './records/RecordsViewConfig';
import {
	renderFilterPopoverButton,
	renderGroupPopoverButton,
	renderPropertiesPopoverButton,
	renderSortPopoverButton,
} from './records/RecordsToolbarPopovers';

export interface RecordsPaneCallbacks {
	app: App;
	studioRoot: HTMLElement;
	settings: BeaconSettings;
	spaceIndex: SpaceIndex;
	onSave: (fullRefresh?: boolean) => Promise<void>;
	onOpenSettings: () => void;
	/** `opts.onPickAnother` lets the host forward Serendipity ("Pick another") to `SideInspector`. */
	onOpenInspector: (space: SpaceConfig, records: VaultRecord[], filePath: string, opts?: { onPickAnother?: () => void }) => void;
}

type DrilldownFilterWithGroups = DrilldownFilter & { groups?: FilterGroup[] };

function cloneDrilldownFilter(filter: DrilldownFilter | null): DrilldownFilterWithGroups | null {
	if (!filter) return null;
	const ext = filter as DrilldownFilterWithGroups;
	const hasRules = filter.rules.length > 0;
	const hasGroups = Boolean(ext.groups?.length);
	if (!hasRules && !hasGroups) return null;
	return {
		rules: filter.rules.map(r => ({ ...r })),
		...(hasGroups ? { groups: ext.groups!.map(g => cloneFilterGroup(g)) } : {}),
		label: filter.label,
	};
}

/**
 * Thin Obsidian Bases-Inspired Records Explorer Controller.
 * Delegates view config, popovers, and batched grid/table rendering to `src/views/records/*`.
 */
export class RecordsPane {
	private searchQuery = '';
	private transientFilter: DrilldownFilterWithGroups | null = null;
	private allowGroupDuringDrill = false;
	private collapsedGroups = new Set<string>();
	private observers: IntersectionObserver[] = [];
	private searchRaf: number | null = null;
	private rafWin: Window | null = null;
	private resultsHostEl: HTMLElement | null = null;
	private currentPage = 1;
	private lastPageScopeKey = '';
	private pickPool: { space: SpaceConfig; items: VaultRecord[] } | null = null;
	private lastPickedPath: string | null = null;

	constructor(private cb: RecordsPaneCallbacks) {}

	updateCallbacks(partial: Partial<RecordsPaneCallbacks>): void {
		Object.assign(this.cb, partial);
	}

	public destroy(): void {
		this.clearObservers();
		if (this.searchRaf !== null) {
			(this.rafWin ?? window).cancelAnimationFrame(this.searchRaf);
			this.searchRaf = null;
		}
		this.rafWin = null;
		this.resultsHostEl = null;
	}

	private clearObservers(): void {
		for (const obs of this.observers) obs.disconnect();
		this.observers = [];
	}

	/** Serendipity: opens a random record from the currently filtered/searched list in the Side Inspector. */
	public pickRandomRecord(): void {
		const pool = this.pickPool;
		if (!pool || !pool.items.length) return;
		const { space, items } = pool;
		let candidates = items;
		if (items.length > 1 && this.lastPickedPath) {
			const others = items.filter(r => r.filePath !== this.lastPickedPath);
			if (others.length) candidates = others;
		}
		const pick = candidates[Math.floor(Math.random() * candidates.length)];
		if (!pick) return;
		this.lastPickedPath = pick.filePath;
		this.cb.onOpenInspector(space, items, pick.filePath, { onPickAnother: () => this.pickRandomRecord() });
	}

	getDrilldownFilter(): DrilldownFilter | null {
		return cloneDrilldownFilter(this.transientFilter);
	}

	restoreDrilldownFilter(filter: DrilldownFilter | null): void {
		this.transientFilter = cloneDrilldownFilter(filter);
		this.currentPage = 1;
	}

	setDrilldownRules(filter: DrilldownFilter | null): void {
		this.allowGroupDuringDrill = false;
		this.transientFilter = cloneDrilldownFilter(filter);
		this.currentPage = 1;
	}

	setDrilldownFilter(field: string, value: string | null, isEmptyCheck = false, operator: FilterOperator = 'is'): void {
		this.allowGroupDuringDrill = false;
		this.currentPage = 1;
		if (!field) { this.transientFilter = null; return; }
		if (isEmptyCheck) {
			this.transientFilter = { rules: [{ id: 'drill-0', property: field, operator: 'empty', value: '' }] };
		} else if (operator === 'not_empty') {
			this.transientFilter = { rules: [{ id: 'drill-0', property: field, operator: 'not_empty', value: '' }] };
		} else if (value !== null) {
			this.transientFilter = { rules: [{ id: 'drill-0', property: field, operator, value }] };
		} else {
			this.transientFilter = null;
		}
	}

	render(container: HTMLElement): void {
		const { settings, spaceIndex } = this.cb;
		const space = settings.spaces.find(s => s.id === settings.activeSpaceId) ?? settings.spaces[0];

		if (!space) {
			const empty = container.createDiv('bc-empty-state');
			empty.createDiv({ text: t('empty_spaces_title'), cls: 'bc-empty-title' });
			empty.createDiv({ text: t('empty_spaces_desc'), cls: 'bc-empty-desc' });
			const cta = empty.createEl('button', { type: 'button', text: t('empty_spaces_cta'), cls: 'bc-btn bc-btn-accent' });
			cta.onclick = () => this.cb.onOpenSettings();
			return;
		}

		if (!space.baseViews.length) {
			space.baseViews.push(createDefaultBaseView(t('rec_view_all'), space.roles.coverImage ?? ''));
		}
		const activeView = space.baseViews.find(v => v.id === space.activeBaseViewId) ?? space.baseViews[0];
		space.activeBaseViewId = activeView.id;

		const schema = spaceIndex.getSchema(space);
		const schemaTypes = new Map<string, PropertyType>(schema.map(p => [p.key, p.type]));
		const allRecords = spaceIndex.getBaseRecords(space);

		if (!activeView.propertiesInitialized && !activeView.visibleProperties.length) {
			activeView.visibleProperties = schema
				.filter(p => p.kind === 'note' && p.key !== activeView.imageProperty)
				.slice(0, 4)
				.map(p => p.key);
			activeView.propertiesInitialized = true;
		}

		const hasTransientFilter = Boolean(
			this.transientFilter &&
			(this.transientFilter.rules.length > 0 || (this.transientFilter.groups?.length ?? 0) > 0),
		);
		const hasActiveViewFilters =
			activeView.filters.rules.length > 0 || (activeView.filters.groups?.length ?? 0) > 0;
		const effectiveViewFilters: FilterGroup = hasTransientFilter && this.transientFilter
			? {
				logic: 'and',
				rules: [...this.transientFilter.rules],
				groups: [
					...(hasActiveViewFilters ? [activeView.filters] : []),
					...(this.transientFilter.groups ?? []),
				],
			}
			: activeView.filters;

		const baseFiltered = QueryEngine.filterRecords(allRecords, {
			globalFilters: space.globalFilters,
			viewFilters: effectiveViewFilters,
			formulas: space.formulas,
		});
		const baseSorted = QueryEngine.sortRecords(baseFiltered, activeView.sorts, space.formulas);

		const applySearch = (qRaw: string): VaultRecord[] => {
			const q = qRaw.trim().toLowerCase();
			if (!q) return baseSorted;
			return baseSorted.filter(r => getRecordSearchHaystack(r).includes(q));
		};

		// Temporarily flatten Records during widget/calendar drilldown (without touching saved view.groupBy!)
		const isDrillActive = hasTransientFilter;
		const effectiveGroupBy = isDrillActive && !this.allowGroupDuringDrill ? undefined : activeView.groupBy;

		const pageScopeKey = [
			space.id,
			activeView.id,
			activeView.layout,
			effectiveGroupBy?.property ?? '',
			JSON.stringify(activeView.filters),
			JSON.stringify(activeView.sorts),
			JSON.stringify(this.transientFilter),
			settings.listNavigationMode ?? 'scroll',
			settings.listPageSize ?? 48,
		].join('|');
		if (this.lastPageScopeKey !== pageScopeKey) {
			this.lastPageScopeKey = pageScopeKey;
			this.currentPage = 1;
		}

		const sorted = applySearch(this.searchQuery);
		const groups = QueryEngine.groupRecords(sorted, effectiveGroupBy, t('base_empty_group'), space.formulas);
		this.pickPool = { space, items: sorted };

		this.clearObservers();
		if (this.searchRaf !== null) { (this.rafWin ?? window).cancelAnimationFrame(this.searchRaf); this.searchRaf = null; }
		this.rafWin = container.ownerDocument.defaultView ?? window;

		// ── Bases Toolbar ──────────────────────────────────────────────────
		const toolbar = container.createDiv('bc-bases-toolbar');
		const left = toolbar.createDiv('bc-bases-left');
		const right = toolbar.createDiv('bc-bases-right');

		const rerender = () => { container.empty(); this.render(container); };
		const saveAndRerender = async () => { await this.cb.onSave(false); rerender(); };

		const applyLiveCardVars = (cardSize: number, aspectRatio: number, imageFit?: 'cover' | 'contain') => {
			if (!this.resultsHostEl) return;
			applyPosterDisplayVars(
				this.resultsHostEl,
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

		renderViewSwitcherButton({
			parent: left,
			space,
			activeView,
			schema,
			onSave: this.cb.onSave,
			onLiveCardStyle: applyLiveCardVars,
			rerender,
		});

		const countEl = left.createSpan({ text: t('results_count', { count: sorted.length }), cls: 'bc-mono' });
		countEl.style.cssText = 'font-size:12px;color:var(--bc-ink-faint);margin-left:6px;';

		if (hasTransientFilter && this.transientFilter) {
			const pill = left.createEl('button', { type: 'button', cls: 'bc-btn bc-btn-ghost bc-mono' });
			pill.dataset.signal = 'true';
			const text = this.transientFilter.label
				|| this.transientFilter.rules
					.map(r => `${r.property} ${t(`op_${r.operator}` as I18nKey)}${r.value ? ` ${r.value}` : ''}`)
					.join(' & ');
			pill.createSpan({ text });
			createIcon(pill, 'x', 12);
			pill.onclick = () => { this.transientFilter = null; this.currentPage = 1; rerender(); };

			const saveDrillBtn = left.createEl('button', { type: 'button', cls: 'bc-btn bc-mono' });
			setButtonContent(saveDrillBtn, 'bookmark-plus', t('rec_save_drill_view'), 13);
			saveDrillBtn.style.cssText = 'height:26px;min-height:26px;font-size:11px;color:var(--bc-accent);border-color:var(--bc-accent);';
			saveDrillBtn.onclick = async () => {
				const drill = this.transientFilter;
				if (!drill) return;
				const clonedRules = drill.rules.map(r => ({ ...r, id: uid('f') }));
				const mergedGroups: FilterGroup[] = [
					...(hasActiveViewFilters ? [cloneFilterGroup(activeView.filters, true)] : []),
					...(drill.groups?.map(g => cloneFilterGroup(g, true)) ?? []),
				];
				const newView: SavedBaseView = {
					...activeView,
					id: uid('view'),
					name: (drill.label || text || `${t('rec_view_default')} ${space.baseViews.length + 1}`).slice(0, 48),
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
				space.baseViews.push(newView);
				space.activeBaseViewId = newView.id;
				this.transientFilter = null;
				this.allowGroupDuringDrill = false;
				this.currentPage = 1;
				await saveAndRerender();
			};
		}

		const randomBtn = right.createEl('button', {
			type: 'button',
			cls: 'bc-rec-icon-btn',
			attr: { title: t('rec_pick_random'), 'aria-label': t('rec_pick_random') },
		});
		createIcon(randomBtn, 'shuffle', 14);
		randomBtn.onclick = () => this.pickRandomRecord();

		if (effectiveGroupBy?.property) {
			const groupKeyOf = (key: string) => `${activeView.id}|${effectiveGroupBy.property}|${key}`;
			const allCollapsed = groups.length > 0 && groups.every(g => this.collapsedGroups.has(groupKeyOf(g.key)));
			const collapseLabel = allCollapsed ? t('rec_expand_all') : t('rec_collapse_all');
			const collapseBtn = right.createEl('button', {
				type: 'button',
				cls: 'bc-rec-icon-btn',
				attr: { title: collapseLabel, 'aria-label': collapseLabel },
			});
			createIcon(collapseBtn, allCollapsed ? 'chevrons-up-down' : 'chevrons-down-up', 14);
			collapseBtn.onclick = () => {
				for (const g of groups) {
					if (allCollapsed) this.collapsedGroups.delete(groupKeyOf(g.key));
					else this.collapsedGroups.add(groupKeyOf(g.key));
				}
				rerender();
			};
		}

		renderSortPopoverButton(right, activeView, schema, saveAndRerender);
		renderGroupPopoverButton(right, activeView, schema, async () => {
			this.allowGroupDuringDrill = true;
			await saveAndRerender();
		}, isDrillActive && !this.allowGroupDuringDrill);
		renderFilterPopoverButton(right, space, activeView, schema, allRecords, saveAndRerender);
		renderPropertiesPopoverButton({
			parent: right,
			studioRoot: this.cb.studioRoot,
			space,
			view: activeView,
			schema,
			sampleRecord: sorted[0],
			onChanged: saveAndRerender,
		});

		const searchInput = right.createEl('input', {
			type: 'text',
			cls: 'bc-input bc-rec-search',
			placeholder: t('base_search'),
			value: this.searchQuery,
		});

		const resultsHost = container.createDiv('bc-records-results');
		this.resultsHostEl = resultsHost;
		applyLiveCardVars(activeView.cardSize, activeView.aspectRatio, activeView.imageFit || 'cover');

		const handleInlineEdit = async (item: VaultRecord, field: string, nextValue: unknown): Promise<void> => {
			if (!isWritableField(field)) return;
			const key = field.trim();
			const af = this.cb.app.vault.getAbstractFileByPath(item.filePath);
			if (!(af instanceof TFile)) return;
			try {
				await this.cb.app.fileManager.processFrontMatter(af, (fm: Record<string, unknown>) => {
					if (nextValue === undefined) delete fm[key];
					else fm[key] = Array.isArray(nextValue) ? [...nextValue] : nextValue;
				});
				if (nextValue === undefined) delete item.fields[key];
				else item.fields[key] = Array.isArray(nextValue) ? [...nextValue] : nextValue;
				spaceIndex.invalidate(space.id);
				new Notice(t('inspector_saved'), 1200);
			} catch (err) {
				console.error('[Beacon] Inline cell edit failed for', item.filePath, err);
			}
		};

		const renderResults = (items: VaultRecord[], grouped: { key: string; records: VaultRecord[] }[]) => {
			this.clearObservers();
			resultsHost.empty();
			countEl.setText(t('results_count', { count: items.length }));

			if (!items.length) {
				const emptyBox = resultsHost.createDiv('bc-empty-state');
				emptyBox.createDiv({ text: t('empty_records'), cls: 'bc-empty-desc' });
				const hasSearch = this.searchQuery.trim().length > 0;
				if (hasSearch || hasTransientFilter || hasActiveViewFilters) {
					const clrBtn = emptyBox.createEl('button', {
						type: 'button',
						cls: 'bc-btn bc-btn-accent',
					});
					setButtonContent(clrBtn, 'rotate-ccw', t('rec_clear_filters'), 13);
					clrBtn.onclick = async () => {
						this.searchQuery = '';
						this.transientFilter = null;
						this.allowGroupDuringDrill = false;
						this.currentPage = 1;
						let filtersChanged = false;
						if (activeView.filters.rules.length > 0 || (activeView.filters.groups?.length ?? 0) > 0) {
							activeView.filters.rules = [];
							activeView.filters.groups = undefined;
							filtersChanged = true;
						}
						if (filtersChanged) {
							await saveAndRerender();
						} else {
							rerender();
						}
					};
				}
				return;
			}

			const isGrouped = Boolean(effectiveGroupBy?.property);
			const isPaginated = settings.listNavigationMode === 'pagination';
			const pageSize = Math.max(1, Math.floor(settings.listPageSize ?? 48));

			let displayGroups = grouped;
			if (isPaginated) {
				const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
				this.currentPage = Math.max(1, Math.min(this.currentPage, totalPages));
				const startIdx = (this.currentPage - 1) * pageSize;
				const pageItems = items.slice(startIdx, startIdx + pageSize);
				displayGroups = isGrouped
					? QueryEngine.groupRecords(pageItems, effectiveGroupBy, t('base_empty_group'), space.formulas)
					: [{ key: '', records: pageItems }];
			}

			const listWrap = resultsHost.createDiv(isGrouped ? 'bc-group-list' : '');
			const registerObserver = (obs: IntersectionObserver) => this.observers.push(obs);

			for (const grp of displayGroups) {
				const sec = listWrap.createDiv('bc-group-section');
				const groupKey = `${activeView.id}|${effectiveGroupBy?.property ?? ''}|${grp.key}`;
				const bodyHost = document.createElement('div');
				bodyHost.className = 'bc-group-body';

				const renderGroupBody = () => {
					bodyHost.empty();
					if (activeView.layout === 'cards') {
						renderCardsGrid({
							parent: bodyHost,
							space,
							view: activeView,
							items: grp.records,
							allSorted: items,
							spaceIndex,
							onOpenInspector: this.cb.onOpenInspector,
							registerObserver,
						});
					} else {
						renderRuledTable({
							parent: bodyHost,
							space,
							view: activeView,
							items: grp.records,
							allSorted: items,
							schema,
							baseRecords: allRecords,
							onOpenInspector: this.cb.onOpenInspector,
							registerObserver,
							onInlineEdit: handleInlineEdit,
							schemaTypes,
							onUpdateSummary: (prop: string, type: TableSummaryType | 'none') => {
								if (!activeView.summaries) activeView.summaries = {};
								activeView.summaries[prop] = type;
								void saveAndRerender();
							},
							onToggleColumnSort: (prop: string) => {
								const primary = activeView.sorts[0];
								if (primary && primary.property === prop) {
									if (primary.direction === 'asc') {
										primary.direction = 'desc';
									} else {
										activeView.sorts.shift();
									}
								} else {
									activeView.sorts = [{ id: uid('s'), property: prop, direction: 'asc' }];
								}
								this.currentPage = 1;
								void saveAndRerender();
							},
						});
					}
				};

				if (isGrouped) {
					const isCollapsed = this.collapsedGroups.has(groupKey);
					const gh = sec.createEl('button', { type: 'button', cls: 'bc-group-header' });
					gh.dataset.collapsed = String(isCollapsed);
					const tw = gh.createDiv('bc-group-title-wrap');
					const chev = createIcon(tw, isCollapsed ? 'chevron-right' : 'chevron-down', 14, 'bc-group-chev');
					tw.createSpan({ text: effectiveGroupBy!.property, cls: 'bc-mono' }).style.cssText = 'font-size:11px;text-transform:uppercase;color:var(--bc-ink-faint);';
					tw.createSpan({ text: grp.key, cls: 'bc-display' }).style.fontSize = '17px';
					gh.createSpan({ text: String(grp.records.length), cls: 'bc-mono' }).style.cssText = 'font-size:12px;color:var(--bc-ink-faint);';

					let rendered = false;
					if (!isCollapsed) {
						renderGroupBody();
						rendered = true;
					} else {
						bodyHost.style.display = 'none';
					}

					gh.onclick = () => {
						const nowCollapsed = !this.collapsedGroups.has(groupKey);
						if (nowCollapsed) {
							this.collapsedGroups.add(groupKey);
							bodyHost.style.display = 'none';
						} else {
							this.collapsedGroups.delete(groupKey);
							bodyHost.style.display = '';
							if (!rendered) {
								renderGroupBody();
								rendered = true;
							}
						}
						gh.dataset.collapsed = String(nowCollapsed);
						setLucideIcon(chev, nowCollapsed ? 'chevron-right' : 'chevron-down', 14);
					};
				} else {
					renderGroupBody();
				}

				sec.appendChild(bodyHost);
			}

			if (isPaginated) {
				renderPaginationBar({
					parent: resultsHost,
					currentPage: this.currentPage,
					totalItems: items.length,
					pageSize,
					onPageChange: (nextPage) => {
						this.currentPage = nextPage;
						renderResults(items, grouped);
						const scroller = resultsHost.closest('.bc-workspace');
						if (scroller) scroller.scrollTop = 0;
					},
				});
			}
		};

		const runSearch = () => {
			const nextSorted = applySearch(this.searchQuery);
			const nextGroups = QueryEngine.groupRecords(nextSorted, effectiveGroupBy, t('base_empty_group'), space.formulas);
			this.pickPool = { space, items: nextSorted };
			renderResults(nextSorted, nextGroups);
		};

		searchInput.addEventListener('input', () => {
			this.searchQuery = searchInput.value;
			this.currentPage = 1;
			const win = this.rafWin ?? window;
			if (this.searchRaf !== null) win.cancelAnimationFrame(this.searchRaf);
			this.searchRaf = win.requestAnimationFrame(() => {
				this.searchRaf = null;
				runSearch();
			});
		});

		searchInput.addEventListener('keydown', (e) => {
			if (e.key !== 'Escape' || searchInput.value.length === 0) return;
			e.preventDefault();
			e.stopPropagation();
			searchInput.value = '';
			this.searchQuery = '';
			this.currentPage = 1;
			if (this.searchRaf !== null) {
				(this.rafWin ?? window).cancelAnimationFrame(this.searchRaf);
				this.searchRaf = null;
			}
			runSearch();
		});

		renderResults(sorted, groups);
	}
}
