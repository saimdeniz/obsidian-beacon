import type { DashboardTabConfig, SpaceConfig, WidgetConfig } from '../types';

let tabSeq = 0;
export function makeTabId(): string {
	tabSeq = (tabSeq + 1) % 100000;
	return `dtab-${Date.now().toString(36)}-${tabSeq}`;
}

/**
 * Ensures a Space has at least one `DashboardTabConfig`.
 * Seamlessly migrates legacy `space.widgets` (including any inline `isSection: true` dividers)
 * into clean separate user-named Dashboard sub-tabs without losing a single widget.
 */
export function ensureDashboardTabs(space: SpaceConfig, defaultName: string): DashboardTabConfig[] {
	if (Array.isArray(space.dashboardTabs) && space.dashboardTabs.length > 0) {
		return space.dashboardTabs;
	}

	const legacyWidgets = Array.isArray(space.widgets) ? space.widgets : [];
	const legacyStrip = Array.isArray(space.indexStrip) ? space.indexStrip : [];

	const hasSections = legacyWidgets.some(w => w.isSection);
	if (!hasSections) {
		const primary: DashboardTabConfig = {
			id: makeTabId(),
			name: defaultName,
			widgets: legacyWidgets.map(w => ({ ...w })),
			indexStrip: legacyStrip.map(ix => ({ ...ix })),
		};
		space.dashboardTabs = [primary];
		space.activeDashboardTabId = primary.id;
		return space.dashboardTabs;
	}

	// Split legacy widgets on each `isSection` marker into its own Dashboard sub-tab
	const tabs: DashboardTabConfig[] = [];
	let current: DashboardTabConfig | null = null;

	for (const w of legacyWidgets) {
		if (w.isSection) {
			current = {
				id: makeTabId(),
				name: (w.title || defaultName).trim() || defaultName,
				widgets: [],
				indexStrip: [],
			};
			tabs.push(current);
			continue;
		}
		if (!current) {
			current = {
				id: makeTabId(),
				name: defaultName,
				widgets: [],
				indexStrip: legacyStrip.map(ix => ({ ...ix })),
			};
			tabs.push(current);
		}
		current.widgets.push({ ...w });
	}

	if (!tabs.length) {
		tabs.push({
			id: makeTabId(),
			name: defaultName,
			widgets: [],
			indexStrip: legacyStrip.map(ix => ({ ...ix })),
		});
	} else if (legacyStrip.length && !tabs.some(tb => tb.indexStrip.length > 0)) {
		tabs[0].indexStrip = legacyStrip.map(ix => ({ ...ix }));
	}

	space.dashboardTabs = tabs;
	space.activeDashboardTabId = tabs[0].id;
	return tabs;
}

/** Returns the active DashboardTabConfig for a Space (always valid). */
export function getActiveDashboardTab(space: SpaceConfig, defaultName: string): DashboardTabConfig {
	const tabs = ensureDashboardTabs(space, defaultName);
	const found = tabs.find(t => t.id === space.activeDashboardTabId) ?? tabs[0];
	space.activeDashboardTabId = found.id;
	return found;
}

/** Finds a widget across all Dashboard tabs of a Space (used by Overview Pins). */
export function findWidgetInSpace(space: SpaceConfig, widgetId: string): WidgetConfig | undefined {
	if (Array.isArray(space.dashboardTabs) && space.dashboardTabs.length > 0) {
		for (const tb of space.dashboardTabs) {
			const hit = tb.widgets.find(w => w.id === widgetId);
			if (hit) return hit;
		}
	}
	return space.widgets.find(w => w.id === widgetId);
}

/** Finds the owning DashboardTabConfig for a widget ID (used so Overview Pins inherit tab-level drillTarget). */
export function findWidgetTabInSpace(space: SpaceConfig, widgetId: string): DashboardTabConfig | undefined {
	if (Array.isArray(space.dashboardTabs) && space.dashboardTabs.length > 0) {
		for (const tb of space.dashboardTabs) {
			if (tb.widgets.some(w => w.id === widgetId)) return tb;
		}
	}
	return undefined;
}
