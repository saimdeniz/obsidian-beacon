import type {
	DrilldownFilter,
	FilterOperator,
	PropertyDescriptor,
	SpaceConfig,
	TimeScope,
	VaultRecord,
	WidgetConfig,
} from '../types';
import { openWidgetBuilderModal } from '../ui/WidgetBuilderModal';
import { renderWidgetCard } from '../ui/primitives/WidgetCardChrome';
import { cloneWidgetConfig } from '../views/dashboard/WidgetActionsMenu';

export interface WidgetGridSectionParams {
	container: HTMLElement;
	studioRoot: HTMLElement;
	space: SpaceConfig;
	widgets: WidgetConfig[];
	records: VaultRecord[];
	schema: PropertyDescriptor[];
	editMode: boolean;
	year: number;
	month: number;
	timeScope?: TimeScope;
	onWidgetsChanged: (nextWidgets: WidgetConfig[]) => Promise<void>;
	onDrillToRecords: (spaceId: string, field: string, value: string | null, isEmptyCheck?: boolean, operator?: FilterOperator) => void;
	onDrillRulesToRecords?: (spaceId: string, filter: DrilldownFilter) => void;
	onDrillToAddonView?: (addonViewId: string, filter: DrilldownFilter) => void;
	onOpenInspector: (space: SpaceConfig, records: VaultRecord[], filePath: string) => void;
}

/**
 * Shared 12-Column Stats Widget Grid Component:
 * Delegates `.bc-cell` card chrome, header, span presets, alternate field tabs,
 * drag-reorder, and drilldown composition to `renderWidgetCard`.
 */
export function renderWidgetGridSection(params: WidgetGridSectionParams): void {
	const {
		container, studioRoot, space, widgets, records, schema, editMode,
		year, month, timeScope = 'library',
		onWidgetsChanged, onDrillToRecords, onDrillRulesToRecords, onDrillToAddonView, onOpenInspector,
	} = params;

	const validWidgets = widgets.filter(w => !w.isSection);
	if (!validWidgets.length) return;

	const grid = container.createDiv('bc-grid bc-embedded-widget-grid');
	let draggedWidgetId: string | null = null;

	for (const config of validWidgets) {
		renderWidgetCard({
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
			dragReorder: {
				getDraggedId: () => draggedWidgetId,
				setDraggedId: (id) => { draggedWidgetId = id; },
				onReorder: async (fromId, toId) => {
					const next = [...widgets];
					const from = next.findIndex(w => w.id === fromId);
					const to = next.findIndex(w => w.id === toId);
					if (from === -1 || to === -1) return;
					const [moved] = next.splice(from, 1);
					next.splice(to, 0, moved);
					await onWidgetsChanged(next);
				},
			},
			onSpanChange: async (sp) => {
				config.span = sp;
				await onWidgetsChanged([...widgets]);
			},
			onEdit: () => {
				openWidgetBuilderModal({
					studioRoot,
					space,
					records,
					schema,
					year,
					month,
					timeScope,
					editing: config,
					onSave: async (updated) => {
						const next = widgets.map(w => (w.id === updated.id ? updated : w));
						await onWidgetsChanged(next);
					},
				});
			},
			onDuplicate: async () => {
				const clone = cloneWidgetConfig(config, false);
				const idx = widgets.findIndex(w => w.id === config.id);
				const next = [...widgets];
				next.splice(idx + 1, 0, clone);
				await onWidgetsChanged(next);
			},
			onDelete: async () => {
				await onWidgetsChanged(widgets.filter(w => w.id !== config.id));
			},
			onDrillToRecords,
			onDrillRulesToRecords,
			onDrillToAddonView,
			onOpenInspector,
			onUpdateConfig: () => onWidgetsChanged([...widgets]),
		});
	}
}
