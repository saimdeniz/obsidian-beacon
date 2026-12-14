import type {
	BeaconSettings,
	DashboardTabConfig,
	DrilldownFilter,
	FilterOperator,
	PropertyDescriptor,
	SavedDashboardTemplate,
	SpaceConfig,
	VaultRecord,
	WidgetConfig,
} from '../types';
import type { SpaceIndex } from '../core/SpaceIndex';
import { QueryEngine } from '../core/QueryEngine';
import { composeWidgetDrilldown } from '../core/DrilldownComposer';
import { ensureDashboardTabs, findWidgetInSpace, findWidgetTabInSpace, getActiveDashboardTab } from '../core/DashboardTabs';
import { uid } from '../core/utils';
import { countFilterRules } from '../ui/FilterGroupEditor';
import { clampWidgetSpan } from '../widgets/WidgetRegistry';
import { renderIndexStrip } from '../widgets/IndexStrip';
import { openWidgetBuilderModal } from '../ui/WidgetBuilderModal';
import { renderWidgetCard } from '../ui/primitives/WidgetCardChrome';
import { renderDashboardTabBar } from './dashboard/DashboardTabBar';
import { cloneWidgetConfig, renderWidgetActionsMenuButton } from './dashboard/WidgetActionsMenu';
import { openTemplatePickerModal, renderEmptyTemplateGallery, type TemplatePayload } from './dashboard/TemplatePicker';
import {
	openOverviewDateSourcesPopover,
	renderCrossSpaceOverviewPanels,
} from './dashboard/CrossSpaceOverview';
import { closePopoverForHost, createAnchoredPopover, createIcon, setButtonContent } from '../ui/primitives';
import { FormulaEngine } from '../core/FormulaEngine';
import { extractDate } from '../core/DateUtils';
import { t, tList } from '../i18n';

export interface DashboardPaneCallbacks {
	studioRoot: HTMLElement;
	settings: BeaconSettings;
	spaceIndex: SpaceIndex;
	editMode: boolean;
	statsOverviewActive: boolean;
	onToggleEdit: (edit: boolean) => void;
	onSave: (fullRefresh?: boolean) => Promise<void>;
	onSwitchSpace?: (spaceId: string) => void;
	onOpenSettings: () => void;
	onDrillToRecords: (spaceId: string, field: string, value: string | null, isEmptyCheck?: boolean, operator?: FilterOperator) => void;
	onDrillRulesToRecords?: (spaceId: string, filter: DrilldownFilter) => void;
	onDrillToAddonView?: (addonViewId: string, filter: DrilldownFilter) => void;
	onOpenInspector: (space: SpaceConfig, records: VaultRecord[], filePath: string) => void;
	onActiveTabChanged?: (tabId: string) => void;
}

export class DashboardPane {
	private draggedWidgetId: string | null = null;

	constructor(private cb: DashboardPaneCallbacks) {}

	render(container: HTMLElement): void {
		const { settings, spaceIndex } = this.cb;

		// 0 Spaces onboarding empty state (zero hardcoded tabs!)
		if (!settings.spaces.length) {
			const empty = container.createDiv('bc-empty-state');
			empty.createDiv({ text: t('empty_spaces_title'), cls: 'bc-empty-title' });
			empty.createDiv({ text: t('empty_spaces_desc'), cls: 'bc-empty-desc' });
			const cta = empty.createEl('button', {
				type: 'button',
				text: t('empty_spaces_cta'),
				cls: 'bc-btn bc-btn-accent',
			});
			cta.classList.add('bc-s-82');
			cta.onclick = () => this.cb.onOpenSettings();
			return;
		}

		const space = settings.spaces.find(s => s.id === settings.activeSpaceId) ?? settings.spaces[0];
		const hadNoTabs = !Array.isArray(space.dashboardTabs) || !space.dashboardTabs.length;
		const tabs = ensureDashboardTabs(space, t('dtab_default_name'));
		const isOverviewMode = settings.spaces.length > 1 && this.cb.statsOverviewActive;
		if (hadNoTabs && space.widgets.some(w => w.isSection)) {
			void this.cb.onSave(false);
		}

		if (isOverviewMode) {
			this.renderStatsOverview(container);
			return;
		}

		const activeTab = getActiveDashboardTab(space, t('dtab_default_name'));

		const spaceRecords = spaceIndex.getScopedRecords(
			space,
			settings.activeTimeScope,
			settings.activeYear,
			settings.activeMonth,
		);
		const schema = spaceIndex.getSchema(space);

		const computeTabRecords = () => countFilterRules(activeTab.filter) > 0
			? QueryEngine.filterRecords(spaceRecords, { viewFilters: activeTab.filter, formulas: space.formulas })
			: spaceRecords;

		const computePreviousPeriod = (): { records?: VaultRecord[]; label?: string } => {
			if (settings.activeTimeScope === 'library') return {};
			const needsComparison = activeTab.indexStrip.some(ix => ix.showComparison)
				|| activeTab.widgets.some(w => w.showComparison);
			if (!needsComparison) return {};

			let prevYear = settings.activeYear;
			let prevMonth = settings.activeMonth;
			let label: string;
			if (settings.activeTimeScope === 'year') {
				prevYear = settings.activeYear - 1;
				label = String(prevYear);
			} else {
				if (settings.activeMonth === 1) { prevMonth = 12; prevYear--; }
				else prevMonth--;
				label = tList('months_short')[prevMonth - 1];
			}
			const rawPrev = spaceIndex.getScopedRecords(space, settings.activeTimeScope, prevYear, prevMonth);
			const scopedPrev = countFilterRules(activeTab.filter) > 0
				? QueryEngine.filterRecords(rawPrev, { viewFilters: activeTab.filter, formulas: space.formulas })
				: rawPrev;
			return { records: scopedPrev, label };
		};

		let records = computeTabRecords();

		// ── Locked 40px Masthead Sub-Bar (Space Title + Count + Right Edit Actions) ──
		const subbar = container.createDiv('bc-subbar');
		const subLeft = subbar.createDiv('bc-subbar-left');
		subLeft.createEl('h1', { text: space.name, cls: 'bc-page-title' });
		const notesCountEl = subLeft.createSpan({
			text: t('notes_count', { count: records.length }),
			cls: 'bc-subbar-meta',
		});

		const applyTemplate = async (tpl: TemplatePayload) => {
			activeTab.widgets = tpl.widgets.map(w => cloneWidgetConfig(w, false));
			if (tpl.indexStrip.length && !activeTab.indexStrip.length) {
				activeTab.indexStrip = tpl.indexStrip.map(ix => ({ ...ix, id: uid('ix') }));
			}
			await this.cb.onSave(true);
		};

		const saveCustomTemplate = async (tpl: SavedDashboardTemplate) => {
			if (!settings.customTemplates) settings.customTemplates = [];
			settings.customTemplates.unshift(tpl);
			await this.cb.onSave(false);
		};

		const deleteCustomTemplate = async (id: string) => {
			settings.customTemplates = (settings.customTemplates ?? []).filter(x => x.id !== id);
			await this.cb.onSave(false);
		};

		const subRight = subbar.createDiv('bc-subbar-right');
		if (this.cb.editMode) {
			const tplBtn = subRight.createEl('button', { type: 'button', cls: 'bc-btn bc-mono' });
			setButtonContent(tplBtn, 'sparkles', t('tpl_btn'), 14);
			tplBtn.onclick = () => {
				openTemplatePickerModal({
					studioRoot: this.cb.studioRoot,
					settings,
					space,
					activeTabName: activeTab.name,
					currentWidgets: activeTab.widgets,
					currentIndexStrip: activeTab.indexStrip,
					records,
					schema,
					onApplyTemplate: applyTemplate,
					onSaveCustomTemplate: saveCustomTemplate,
					onDeleteCustomTemplate: deleteCustomTemplate,
				});
			};

			const addBtn = subRight.createEl('button', {
				type: 'button',
				cls: 'bc-btn bc-btn-accent',
			});
			setButtonContent(addBtn, 'plus', t('add_widget').replace(/^\+\s*/, ''), 15);
			addBtn.onclick = () => {
				openWidgetBuilderModal({
					studioRoot: this.cb.studioRoot,
					space,
					records,
					schema,
					year: settings.activeYear,
					month: settings.activeMonth,
					timeScope: settings.activeTimeScope,
					tabDrillTarget: activeTab.drillTarget,
					onSave: async (cfg) => {
						activeTab.widgets.push(cfg);
						await this.cb.onSave(true);
					},
				});
			};

			const doneBtn = subRight.createEl('button', {
				type: 'button',
				text: t('edit_done'),
				cls: 'bc-btn',
			});
			doneBtn.onclick = () => this.cb.onToggleEdit(false);
		} else {
			if (settings.activeTimeScope !== 'library') {
				const boundDate = space.roles.primaryDate || space.roles.rangeStartDate;
				const dateProps = schema.filter(p => p.type === 'date');
				const openDateRolePopover = (anchor: HTMLElement) => {
					if (!dateProps.length) {
						this.cb.onOpenSettings();
						return;
					}
					if (closePopoverForHost(anchor, 'date-role-switch')) return;
					const { el: pop, close } = createAnchoredPopover({
						host: anchor,
						key: 'date-role-switch',
						align: 'right',
						width: '256px',
					});
					pop.addClass('bc-date-role-pop');
					const head = pop.createDiv('bc-hdr-pop-head');
					head.createDiv({ text: t('date_role_switch_title'), cls: 'bc-hdr-pop-title' });

					const allBase = spaceIndex.getBaseRecords(space);
					const countUndated = (fieldKey: string): number => {
						let missing = 0;
						for (const rec of allBase) {
							const raw = FormulaEngine.getRecordValue(rec, fieldKey, space.formulas);
							if (!extractDate(raw)) missing++;
						}
						return missing;
					};

					const list = pop.createDiv('bc-hdr-pop-list');
					for (const dp of dateProps) {
						const active = dp.key === boundDate;
						const row = list.createEl('button', { type: 'button', cls: 'bc-hdr-pop-row' });
						row.dataset.active = String(active);
						const l = row.createSpan('bc-flyout-item-l');
						createIcon(l, 'calendar', 13);
						l.createSpan({ text: dp.key });
						const undatedN = countUndated(dp.key);
						row.createSpan({
							text: t('date_role_undated', { n: undatedN }),
							cls: 'bc-mono bc-flyout-meta',
						});
						row.onclick = async () => {
							if (active) { close(); return; }
							space.roles.primaryDate = dp.key;
							close();
							await this.cb.onSave(true);
						};
					}

					if (boundDate) {
						const undatedCount = countUndated(boundDate);
						const foot = pop.createDiv('bc-hdr-pop-foot');
						if (undatedCount > 0) {
							const drillBtn = foot.createEl('button', {
								type: 'button',
								text: `${t('date_role_view_undated')} (${undatedCount})`,
								cls: 'bc-btn bc-btn-ghost bc-mono',
							});
							drillBtn.classList.add('bc-w-full');
							drillBtn.onclick = () => {
								close();
								this.cb.onDrillToRecords(space.id, boundDate, null, true);
							};
						}
					}
				};

				if (boundDate) {
					const badge = subRight.createEl('button', {
						type: 'button',
						text: t('scope_filtered_by', { field: boundDate }),
						cls: 'bc-subbar-date-btn bc-mono',
						attr: { title: t('date_role_switch_title') },
					});
					badge.onclick = (e) => { e.stopPropagation(); openDateRolePopover(badge); };
				} else {
					const warn = subRight.createEl('button', {
						type: 'button',
						text: t('scope_no_date_cta'),
						cls: 'bc-subbar-date-warn bc-mono',
						attr: { title: t('scope_no_date_tip') },
					});
					warn.onclick = (e) => { e.stopPropagation(); openDateRolePopover(warn); };
				}
			}
			const srcSummary = space.source.mode === 'property'
				? `${space.source.propertyKey ?? ''}=${space.source.propertyValue ?? ''}`
				: (space.source.value || space.source.mode);
			subRight.createSpan({ text: srcSummary, cls: 'bc-subbar-meta' });
		}

		// Dedicated Tab Body Host so live Tab Filter changes update widgets in place WITHOUT closing open popovers!
		const tabStripHost = container.createDiv();
		const bodyHost = container.createDiv();

		const renderTabBody = () => {
			records = computeTabRecords();
			const prevPeriod = computePreviousPeriod();
			notesCountEl.setText(t('notes_count', { count: records.length }));
			bodyHost.empty();

			// ── Optional Broadsheet Index Strip (Scoped to active Dashboard Tab) ──
			renderIndexStrip({
				parent: bodyHost,
				studioRoot: this.cb.studioRoot,
				space,
				items: activeTab.indexStrip,
				records,
				previousRecords: prevPeriod.records,
				previousPeriodLabel: prevPeriod.label,
				schema,
				editMode: this.cb.editMode,
				onSave: () => this.cb.onSave(true),
				onInspectMetric: (ix) => {
					const isPercentTrue = ix.aggregation === 'percent_true' && Boolean(ix.field);
					const isFieldFiltered = Boolean(ix.field && ix.field !== 'file.name' && ix.aggregation !== 'formula');
					if (this.cb.onDrillRulesToRecords) {
						const composed = composeWidgetDrilldown({
							space,
							timeScope: settings.activeTimeScope,
							year: settings.activeYear,
							month: settings.activeMonth,
							tabFilter: activeTab.filter,
							tabName: activeTab.name,
							field: isPercentTrue || isFieldFiltered ? ix.field : '',
							val: isPercentTrue ? 'true' : (isFieldFiltered ? '' : null),
							operator: isPercentTrue ? 'is' : 'not_empty',
						});
						if (composed.rules.length > 0 || (composed.groups?.length ?? 0) > 0) {
							this.cb.onDrillRulesToRecords(space.id, composed);
							return;
						}
					}
					if (isPercentTrue) {
						this.cb.onDrillToRecords(space.id, ix.field, 'true', false, 'is');
					} else if (isFieldFiltered) {
						this.cb.onDrillToRecords(space.id, ix.field, '', false, 'not_empty');
					} else {
						this.cb.onDrillToRecords(space.id, '', null);
					}
				},
			});

			// ── 12-Col Broadsheet Ruled Grid ──────────────────────────────────
			if (!activeTab.widgets.length) {
				renderEmptyTemplateGallery({
					parent: bodyHost,
					settings,
					space,
					records,
					schema,
					onApplyTemplate: applyTemplate,
					onDeleteCustomTemplate: async (id) => {
						await deleteCustomTemplate(id);
						await this.cb.onSave(true);
					},
					onStartBlank: () => {
						openWidgetBuilderModal({
							studioRoot: this.cb.studioRoot,
							space,
							records,
							schema,
							year: settings.activeYear,
							month: settings.activeMonth,
							timeScope: settings.activeTimeScope,
							onSave: async (cfg) => {
								activeTab.widgets.push(cfg);
								await this.cb.onSave(true);
							},
						});
					},
				});
				return;
			}

			const grid = bodyHost.createDiv('bc-grid');
			for (const w of activeTab.widgets) {
				if (w.isSection) continue;
				this.renderWidgetCell(grid, space, activeTab, w, records, schema, false, prevPeriod.records, prevPeriod.label);
			}
		};

		// ── Left-Anchored Editorial Dashboard Tab Strip (Zero Layout Shift) ───
		renderDashboardTabBar({
			parent: tabStripHost,
			space,
			tabs,
			activeTab,
			schema,
			spaceRecords,
			editMode: this.cb.editMode,
			onSave: this.cb.onSave,
			onLiveBodyRefresh: renderTabBody,
			onActiveTabChanged: this.cb.onActiveTabChanged,
		});

		renderTabBody();
	}

	private renderStatsOverview(container: HTMLElement): void {
		const { settings, spaceIndex } = this.cb;
		const targetYear = settings.activeYear || new Date().getUTCFullYear();
		const targetMonth = settings.activeMonth || (new Date().getUTCMonth() + 1);

		const subbar = container.createDiv('bc-subbar');
		const subLeft = subbar.createDiv('bc-subbar-left');
		subLeft.createEl('h1', { text: t('ov_tab_label'), cls: 'bc-page-title' });
		subLeft.createSpan({
			text: t('ov_tab_sub', { count: settings.spaces.length }),
			cls: 'bc-subbar-meta',
		});

		const subRight = subbar.createDiv('bc-subbar-right');
		const redrawOverview = () => {
			container.empty();
			this.renderStatsOverview(container);
		};

		const srcBtn = subRight.createEl('button', { type: 'button', cls: 'bc-btn bc-mono' });
		setButtonContent(srcBtn, 'sliders-horizontal', t('ov_date_sources'), 13);
		srcBtn.onclick = () => openOverviewDateSourcesPopover({
			host: srcBtn,
			settings,
			spaceIndex,
			onSave: this.cb.onSave,
			onRedraw: redrawOverview,
		});

		if (this.cb.editMode) {
			const doneBtn = subRight.createEl('button', {
				type: 'button',
				text: t('edit_done'),
				cls: 'bc-btn',
			});
			doneBtn.onclick = () => this.cb.onToggleEdit(false);
		}

		// 3 Native Beacon-Styled Cross-Space Comparative Analytics Panels synced with All Time | Year | Month
		renderCrossSpaceOverviewPanels({
			container,
			settings,
			spaceIndex,
			editMode: this.cb.editMode,
			timeScope: settings.activeTimeScope,
			targetYear,
			targetMonth,
			onChangeYear: (yr) => {
				settings.activeYear = yr;
				void this.cb.onSave(true);
			},
			onSwitchSpace: (spaceId) => {
				if (this.cb.onSwitchSpace) {
					this.cb.onSwitchSpace(spaceId);
				} else {
					settings.activeSpaceId = spaceId;
					void this.cb.onSave(true);
				}
			},
			onSave: this.cb.onSave,
			onRedraw: redrawOverview,
		});

		// Resolve valid pinned widgets from any Space
		const validPins = settings.overviewPins
			.map(pin => {
				const sp = settings.spaces.find(s => s.id === pin.spaceId);
				const w = sp ? findWidgetInSpace(sp, pin.widgetId) : undefined;
				return sp && w ? { pin, space: sp, widget: w } : null;
			})
			.filter((x): x is NonNullable<typeof x> => x !== null);

		if (!validPins.length) {
			const empty = container.createDiv('bc-empty-state bc-overview-pins-empty');
			empty.createDiv({ text: t('empty_overview_title'), cls: 'bc-empty-title' });
			empty.createDiv({ text: t('empty_overview_desc'), cls: 'bc-empty-desc' });
			return;
		}

		const grid = container.createDiv('bc-grid');
		const scopedRecordsBySpace = new Map<string, VaultRecord[]>();
		const schemaBySpace = new Map<string, PropertyDescriptor[]>();
		for (const { pin, space: pinSpace, widget } of validPins) {
			let recs = scopedRecordsBySpace.get(pinSpace.id);
			if (!recs) {
				recs = spaceIndex.getScopedRecords(
					pinSpace,
					settings.activeTimeScope,
					settings.activeYear,
					settings.activeMonth,
				);
				scopedRecordsBySpace.set(pinSpace.id, recs);
			}
			let sc = schemaBySpace.get(pinSpace.id);
			if (!sc) {
				sc = spaceIndex.getSchema(pinSpace);
				schemaBySpace.set(pinSpace.id, sc);
			}
			const effectiveWidget: WidgetConfig = pin.spanOverride
				? { ...widget, span: clampWidgetSpan(widget.type, pin.spanOverride) }
				: widget;
			this.renderWidgetCell(grid, pinSpace, null, effectiveWidget, recs, sc, true);
		}
	}

	private renderWidgetCell(
		grid: HTMLElement,
		space: SpaceConfig,
		ownerTab: DashboardTabConfig | null,
		config: WidgetConfig,
		spaceRecords: VaultRecord[],
		schema: PropertyDescriptor[],
		isOverviewPin: boolean,
		previousRecords?: VaultRecord[],
		previousPeriodLabel?: string,
	): void {
		const { settings, editMode } = this.cb;
		const tabFilter = ownerTab?.filter && countFilterRules(ownerTab.filter) > 0
			? ownerTab.filter
			: null;
		const tabDrillTarget = ownerTab?.drillTarget
			?? (isOverviewPin ? findWidgetTabInSpace(space, config.id)?.drillTarget : undefined);

		renderWidgetCard({
			grid,
			studioRoot: this.cb.studioRoot,
			space,
			config,
			records: spaceRecords,
			schema,
			year: settings.activeYear,
			month: settings.activeMonth,
			timeScope: settings.activeTimeScope,
			editMode,
			title: isOverviewPin ? `${space.name} · ${config.title}` : undefined,
			previousRecords,
			previousPeriodLabel,
			tabFilter,
			tabName: tabFilter ? ownerTab?.name : undefined,
			tabDrillTarget,
			dragReorder: {
				getDraggedId: () => this.draggedWidgetId,
				setDraggedId: (id) => { this.draggedWidgetId = id; },
				onReorder: async (fromId, toId) => {
					if (isOverviewPin) {
						const pins = settings.overviewPins;
						const fi = pins.findIndex(p => p.widgetId === fromId);
						const ti = pins.findIndex(p => p.widgetId === toId);
						if (fi > -1 && ti > -1) {
							const [moved] = pins.splice(fi, 1);
							pins.splice(ti, 0, moved);
							await this.cb.onSave(true);
						}
					} else if (ownerTab) {
						const list = ownerTab.widgets;
						const fi = list.findIndex(w => w.id === fromId);
						const ti = list.findIndex(w => w.id === toId);
						if (fi > -1 && ti > -1) {
							const [moved] = list.splice(fi, 1);
							list.splice(ti, 0, moved);
							await this.cb.onSave(true);
						}
					}
				},
			},
			onSpanChange: async (sp) => {
				if (isOverviewPin) {
					const ref = settings.overviewPins.find(p => p.widgetId === config.id);
					if (ref) ref.spanOverride = sp;
				} else {
					config.span = sp;
				}
				await this.cb.onSave(true);
			},
			onEdit: isOverviewPin ? undefined : () => {
				openWidgetBuilderModal({
					studioRoot: this.cb.studioRoot,
					space,
					records: spaceRecords,
					schema,
					year: settings.activeYear,
					month: settings.activeMonth,
					timeScope: settings.activeTimeScope,
					editing: config,
					tabDrillTarget: ownerTab?.drillTarget,
					onSave: async (updated) => {
						const list = ownerTab ? ownerTab.widgets : space.widgets;
						const idx = list.findIndex(w => w.id === updated.id);
						if (idx > -1) list[idx] = updated;
						await this.cb.onSave(true);
					},
				});
			},
			renderExtraEditTools: (tools) => {
				const isPinned = settings.overviewPins.some(p => p.widgetId === config.id);
				const pinBtn = tools.createEl('button', {
					type: 'button',
					cls: 'bc-span-chip',
					attr: { title: isPinned ? t('unpin_widget') : t('pin_widget') },
				});
				createIcon(pinBtn, isPinned ? 'pin' : 'pin-off', 12);
				pinBtn.dataset.active = String(isPinned);
				pinBtn.onclick = async (e) => {
					e.stopPropagation();
					if (isPinned) {
						settings.overviewPins = settings.overviewPins.filter(p => p.widgetId !== config.id);
					} else {
						settings.overviewPins.push({ spaceId: space.id, widgetId: config.id });
					}
					await this.cb.onSave(true);
				};

				if (!isOverviewPin && ownerTab) {
					renderWidgetActionsMenuButton({
						tools,
						space,
						ownerTab,
						config,
						onSave: this.cb.onSave,
					});
				}
			},
			onDelete: isOverviewPin ? undefined : async () => {
				if (ownerTab) {
					ownerTab.widgets = ownerTab.widgets.filter(w => w.id !== config.id);
				} else {
					space.widgets = space.widgets.filter(w => w.id !== config.id);
				}
				settings.overviewPins = settings.overviewPins.filter(p => p.widgetId !== config.id);
				await this.cb.onSave(true);
			},
			onDrillToRecords: this.cb.onDrillToRecords,
			onDrillRulesToRecords: this.cb.onDrillRulesToRecords,
			onDrillToAddonView: this.cb.onDrillToAddonView,
			onOpenInspector: this.cb.onOpenInspector,
			onUpdateConfig: () => this.cb.onSave(true),
		});
	}
}
