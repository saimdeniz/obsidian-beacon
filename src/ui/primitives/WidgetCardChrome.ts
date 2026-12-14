import type {
	DrilldownFilter,
	FilterGroup,
	FilterOperator,
	PropertyDescriptor,
	SpaceConfig,
	TimeScope,
	VaultRecord,
	WidgetConfig,
	WidgetSpan,
} from '../../types';
import { applyWidgetAccentVars } from '../../core/ColorEngine';
import { composeWidgetDrilldown } from '../../core/DrilldownComposer';
import { QueryEngine } from '../../core/QueryEngine';
import { clampWidgetSpan, WIDGET_RULES } from '../../widgets/WidgetRegistry';
import { renderWidgetBody } from '../../widgets/renderWidget';
import { attachListDragReorder } from './DragReorder';
import { createIcon } from './Icon';
import { t } from '../../i18n';

export interface WidgetCardDragReorderOptions {
	getDraggedId: () => string | null;
	setDraggedId: (id: string | null) => void;
	onReorder: (fromId: string, toId: string) => void | Promise<void>;
}

export interface WidgetCardChromeOptions {
	grid: HTMLElement;
	studioRoot: HTMLElement;
	space: SpaceConfig;
	config: WidgetConfig;
	records: VaultRecord[];
	schema: PropertyDescriptor[];
	year: number;
	month: number;
	timeScope: TimeScope;
	editMode: boolean;
	/** Optional display title override (e.g. `${space.name} · ${config.title}` for overview pins). */
	title?: string;
	/** Optional previous-period records for period-over-period comparison badges. */
	previousRecords?: VaultRecord[];
	previousPeriodLabel?: string;
	/** Optional active Dashboard Tab filter & name composed into widget drilldowns. */
	tabFilter?: FilterGroup | null;
	tabName?: string;
	/** Optional drag-and-drop reorder binding when `editMode` is true. */
	dragReorder?: WidgetCardDragReorderOptions;
	/** Edit Mode callbacks (omit any action not supported for this card, e.g. overview pins). */
	onSpanChange?: (span: WidgetSpan) => void | Promise<void>;
	onEdit?: () => void;
	onDuplicate?: () => void | Promise<void>;
	onDelete?: () => void | Promise<void>;
	/** Optional hook to render additional edit-mode buttons (e.g. Pin toggle, `⋯` tab menu) before Delete. */
	renderExtraEditTools?: (tools: HTMLElement) => void;
	/** Drilldown & record inspector callbacks. */
	onDrillToRecords?: (
		spaceId: string,
		field: string,
		value: string | null,
		isEmptyCheck?: boolean,
		operator?: FilterOperator,
	) => void;
	onDrillRulesToRecords?: (spaceId: string, filter: DrilldownFilter) => void;
	onOpenInspector?: (space: SpaceConfig, records: VaultRecord[], filePath: string) => void;
	/** Called when a widget updates its inline settings (e.g. Activity resolution/style, Weekday stack). */
	onUpdateConfig?: () => Promise<void>;
}

export interface WidgetCardChromeHandle {
	cell: HTMLElement;
	header: HTMLElement;
	headerMetaSlot: HTMLElement;
	body: HTMLElement;
	redraw: () => void;
}

function renderCardFieldTabs(params: {
	header: HTMLElement;
	fields: string[];
	activeField: string;
	onSelect: (field: string) => void;
}): void {
	const { header, fields, activeField, onSelect } = params;
	const row = header.createDiv('bc-cell-field-tabs');
	let current = activeField;
	const btns: { f: string; el: HTMLButtonElement }[] = [];

	for (const f of fields) {
		const b = row.createEl('button', {
			type: 'button',
			text: f,
			cls: 'bc-cell-field-tab',
		});
		b.dataset.active = String(f === current);
		btns.push({ f, el: b });
		b.onclick = (e) => {
			e.stopPropagation();
			if (f === current) return;
			current = f;
			for (const item of btns) item.el.dataset.active = String(item.f === current);
			onSelect(f);
		};
	}
}

/**
 * Shared Widget Card Chrome primitive used by both `DashboardPane` and `WidgetGridSection`:
 * - Creates `.bc-cell` with constrained span & height tier
 * - Attaches HTML5 drag-and-drop reorder via `attachListDragReorder` when `editMode` is active
 * - Builds the locked 26px `.bc-cell-header` (title, `headerMetaSlot` for missing-data pills & inline year nav,
 *   alternate field switcher tabs in read mode, and span chips / edit / duplicate / extra / delete actions in edit mode)
 * - Renders `.bc-cell-body` via `renderWidgetBody` with unified multi-layer drilldown composition
 */
export function renderWidgetCard(opts: WidgetCardChromeOptions): WidgetCardChromeHandle | null {
	const {
		grid,
		studioRoot,
		space,
		config,
		records,
		schema,
		year,
		month,
		timeScope,
		editMode,
		title,
		previousRecords,
		previousPeriodLabel,
		tabFilter,
		tabName,
		dragReorder,
		onSpanChange,
		onEdit,
		onDuplicate,
		onDelete,
		renderExtraEditTools,
		onDrillToRecords,
		onDrillRulesToRecords,
		onOpenInspector,
		onUpdateConfig,
	} = opts;

	const rule = WIDGET_RULES[config.type];
	if (!rule) return null;

	const safeSpan = clampWidgetSpan(config.type, config.span);
	const heightCls = rule.heightTier === 'compact' ? 'bc-h-compact' : 'bc-h-standard';

	const cell = grid.createEl('article', {
		cls: `bc-cell bc-span-${safeSpan} ${heightCls}`,
		attr: { 'data-wid': config.id },
	});
	const themeMode = studioRoot.dataset.mode === 'light' ? 'light' : 'dark';
	applyWidgetAccentVars(cell, config.accentColor, themeMode);

	if (editMode && dragReorder) {
		attachListDragReorder({
			el: cell,
			container: grid,
			id: config.id,
			getDraggedId: dragReorder.getDraggedId,
			setDraggedId: dragReorder.setDraggedId,
			onReorder: dragReorder.onReorder,
		});
	}

	// Locked 26px Widget Header
	const header = cell.createDiv('bc-cell-header');
	const titleGroup = header.createDiv('bc-cell-title-group');
	if (editMode && dragReorder) {
		createIcon(titleGroup, 'grip-vertical', 13, 'bc-drag-grip');
	}
	const titleText = title ?? config.title;
	const titleEl = titleGroup.createSpan({ text: titleText, cls: 'bc-cell-title', attr: { title: titleText } });
	const headerMetaSlot = titleGroup.createDiv('bc-cell-header-meta');

	if (editMode) {
		const tools = header.createDiv('bc-cell-edit-tools');

		if (onSpanChange) {
			for (const sp of rule.allowedSpans) {
				const spBtn = tools.createEl('button', {
					type: 'button',
					text: String(sp),
					cls: 'bc-span-chip',
					attr: { title: t('cols_unit', { n: sp }) },
				});
				spBtn.dataset.active = String(safeSpan === sp);
				spBtn.onclick = async (e) => {
					e.stopPropagation();
					await onSpanChange(sp as WidgetSpan);
				};
			}
		}

		if (onEdit) {
			const editBtn = tools.createEl('button', {
				type: 'button',
				cls: 'bc-span-chip',
				attr: { title: t('edit_widget') },
			});
			createIcon(editBtn, 'pencil', 12);
			editBtn.onclick = (e) => {
				e.stopPropagation();
				onEdit();
			};
		}

		if (onDuplicate) {
			const dupBtn = tools.createEl('button', {
				type: 'button',
				cls: 'bc-span-chip',
				attr: { title: t('wact_duplicate') },
			});
			createIcon(dupBtn, 'copy', 12);
			dupBtn.onclick = async (e) => {
				e.stopPropagation();
				await onDuplicate();
			};
		}

		renderExtraEditTools?.(tools);

		if (onDelete) {
			const delBtn = tools.createEl('button', {
				type: 'button',
				cls: 'bc-span-chip bc-btn-danger',
				attr: { title: t('remove_widget') },
			});
			createIcon(delBtn, 'x', 12);
			delBtn.onclick = async (e) => {
				e.stopPropagation();
				await onDelete();
			};
		}
	}

	const widgetRecords = config.filter
		? QueryEngine.filterRecords(records, { viewFilters: config.filter, formulas: space.formulas })
		: records;
	const prevWidgetRecords = previousRecords && config.filter
		? QueryEngine.filterRecords(previousRecords, { viewFilters: config.filter, formulas: space.formulas })
		: previousRecords;

	const allFields = !editMode && config.alternateFields?.length
		? [config.field, ...config.alternateFields].filter(Boolean)
		: [];
	let activeField = config.field;

	const body = cell.createDiv('bc-cell-body');

	const resolveTitleForField = (fieldKey: string): string => {
		if (!config.field || fieldKey === config.field) return titleText;
		const suffixRe = new RegExp(`(\\s*[·\\-–:]\\s*)${config.field.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
		if (suffixRe.test(titleText)) return titleText.replace(suffixRe, `$1${fieldKey}`);
		if (titleText.toLowerCase() === config.field.toLowerCase()) return fieldKey;
		return titleText;
	};

	const drawBody = (fieldKey: string) => {
		body.empty();
		headerMetaSlot.empty();
		const displayTitle = resolveTitleForField(fieldKey);
		titleEl.setText(displayTitle);
		titleEl.setAttribute('title', displayTitle);
		const effectiveCfg: WidgetConfig = fieldKey === config.field
			? config
			: { ...config, field: fieldKey, title: displayTitle };

		const handleSingleDrill = (
			field: string,
			val: string | null,
			isEmptyCheck?: boolean,
			operator: FilterOperator = 'is',
		) => {
			if (onDrillRulesToRecords) {
				const composed = composeWidgetDrilldown({
					space,
					timeScope,
					year,
					month,
					tabFilter,
					tabName: tabFilter ? tabName : undefined,
					widgetFilter: config.filter,
					field,
					val,
					isEmptyCheck,
					operator,
				});
				if (composed.rules.length > 0 || (composed.groups?.length ?? 0) > 0) {
					onDrillRulesToRecords(space.id, composed);
					return;
				}
			}
			onDrillToRecords?.(space.id, field, val, isEmptyCheck, operator);
		};

		const handleRulesDrill = (filter: DrilldownFilter) => {
			if (!onDrillRulesToRecords) return;
			const existingGroups = (filter as DrilldownFilter & { groups?: FilterGroup[] }).groups;
			const composed = composeWidgetDrilldown({
				space,
				timeScope,
				year,
				month,
				tabFilter,
				tabName: tabFilter ? tabName : undefined,
				widgetFilter: config.filter,
				baseRules: filter.rules,
				baseGroups: existingGroups,
				label: filter.label,
			});
			onDrillRulesToRecords(space.id, composed);
		};

		const canDrillSingle = !editMode && Boolean(onDrillToRecords || onDrillRulesToRecords);
		const canDrillRules = !editMode && Boolean(onDrillRulesToRecords);

		renderWidgetBody({
			container: body,
			headerMetaSlot,
			studioRoot,
			config: effectiveCfg,
			space,
			records: widgetRecords,
			previousRecords: prevWidgetRecords,
			previousPeriodLabel,
			schema,
			year,
			month,
			timeScope,
			onDrillFilter: canDrillSingle ? handleSingleDrill : undefined,
			onDrillRules: canDrillRules ? handleRulesDrill : undefined,
			onOpenRecord: editMode || !onOpenInspector
				? undefined
				: (filePath) => onOpenInspector(space, widgetRecords, filePath),
			onUpdateConfig,
		}, !editMode);
	};

	if (!editMode) {
		if (allFields.length > 1) {
			renderCardFieldTabs({
				header,
				fields: allFields,
				activeField,
				onSelect: (nextField) => {
					activeField = nextField;
					drawBody(nextField);
				},
			});
		} else {
			const fieldLabel = config.field === '__schema__' ? t('prop_schema_label') : (config.field || '');
			header.createSpan({ text: fieldLabel, cls: 'bc-cell-field' });
		}
	}

	drawBody(activeField);

	return {
		cell,
		header,
		headerMetaSlot,
		body,
		redraw: () => drawBody(activeField),
	};
}
