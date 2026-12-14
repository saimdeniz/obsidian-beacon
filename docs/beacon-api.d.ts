/**
 * Beacon Extension API v2 — Drop-in TypeScript Declaration for Third-Party Addons
 *
 * Copy this file into your Obsidian plugin's `src/` folder for full IntelliSense
 * and strict type-checking against Beacon Studio (`app.plugins.plugins['beacon-studio'].api`).
 *
 * @see ./ADDONS.md for full lifecycle, UI kit, and best-practice documentation.
 */

export type BeaconLocaleCode = 'en' | 'tr';
export type BeaconThemeMode = 'dark' | 'light';
export type BeaconPropertyType = 'text' | 'number' | 'date' | 'boolean' | 'list';
export type BeaconStudioViewMode =
	| 'home'
	| 'dashboard'
	| 'profile'
	| 'records'
	| 'calendar'
	| 'diary'
	| 'notes'
	| 'tags'
	| 'settings'
	| 'addon';

export interface BeaconSpaceConfig {
	id: string;
	name: string;
	source?: {
		mode: 'folder' | 'tag' | 'property';
		value: string;
		propertyKey?: string;
		propertyValue?: string;
	};
	roles?: {
		primaryDate?: string;
		rangeStartDate?: string;
		coverImage?: string;
		rating?: string;
	};
	propertyFormats?: Record<string, {
		mode: 'raw' | 'duration_min' | 'duration_sec' | 'duration_ms' | 'custom_scale';
		display?: 'h' | 'hm' | 'd' | 'm' | 's';
		unit?: string;
	}>;
}

export interface BeaconVaultRecord {
	filePath: string;
	basename: string;
	title: string;
	fields: Record<string, unknown>;
}

export interface BeaconPropertyDescriptor {
	key: string;
	type: BeaconPropertyType;
	kind: 'note' | 'file' | 'formula' | 'addon';
	coverage?: number;
}

export interface BeaconDrilldownRule {
	id: string;
	property: string;
	operator:
		| 'is'
		| 'is_not'
		| 'contains'
		| 'not_contains'
		| 'empty'
		| 'not_empty'
		| 'gt'
		| 'gte'
		| 'lt'
		| 'lte'
		| 'before'
		| 'after';
	value: string;
}

export interface BeaconDrilldownFilter {
	rules: BeaconDrilldownRule[];
	label?: string;
}

export interface BeaconThemeSnapshot {
	mode: BeaconThemeMode;
	accentHex: string;
	locale: BeaconLocaleCode;
}

export interface BeaconCollectionExtraSort {
	id: string;
	label: string;
	compare: (a: BeaconVaultRecord, b: BeaconVaultRecord) => number;
}

export interface BeaconCollectionExtraColumn {
	id: string;
	label: string;
	numeric?: boolean;
	render: (td: HTMLElement, record: BeaconVaultRecord) => void;
}

export interface BeaconSharedCollectionViewOptions {
	container: HTMLElement;
	studioRoot: HTMLElement;
	space: BeaconSpaceConfig;
	records: BeaconVaultRecord[];
	schema: BeaconPropertyDescriptor[];
	/** Persistent SavedBaseView[] owned by your addon's plugin settings. */
	savedViews: unknown[];
	/** Optional persistent "All views" FilterGroup owned by this addon view (isolated from Space Library's globalFilters). */
	globalFilters?: unknown;
	activeViewId?: string;
	onSelectViewId: (viewId: string) => void;
	onSave: () => Promise<void>;
	onOpenInspector: (filePath: string, poolPaths: string[]) => void;
	/** Optional pre-filter executed after Saved Views and drilldown filters. */
	filterVisible?: (records: BeaconVaultRecord[]) => BeaconVaultRecord[];
	extraSorts?: BeaconCollectionExtraSort[];
	activeExtraSortId?: string;
	onExtraSortChange?: (id: string) => void;
	/** Optional summary suffix appended next to the result count (e.g. " · $420.00"). */
	extraMetaText?: (visible: BeaconVaultRecord[]) => string;
	/** Optional right-toolbar buttons mounted before Sort / Group / Filter / Properties. */
	renderToolbarActions?: (rightEl: HTMLElement, triggerRefresh: () => void) => void;
	/**
	 * Mounted ONCE below the toolbar (never torn down during filter/sort/drag updates).
	 * Optionally returns an updater invoked whenever the visible record set changes.
	 */
	mountBelowToolbar?: (
		hostEl: HTMLElement,
		triggerRefresh: () => void,
	) => ((visible: BeaconVaultRecord[]) => void) | void;
	renderCardOverlay?: (mediaEl: HTMLElement, record: BeaconVaultRecord) => void;
	isCardHighlighted?: (record: BeaconVaultRecord) => boolean;
	renderCardFooter?: (bodyEl: HTMLElement, record: BeaconVaultRecord) => void;
	extraTableColumns?: BeaconCollectionExtraColumn[];
	/** Transient drilldown filter passed from Stats widgets or Index Strip metrics. */
	drilldownFilter?: BeaconDrilldownFilter | null;
	onClearDrilldown?: () => void;
	emptyText?: string;
}

export interface BeaconSharedUI {
	createDropdown: <T extends string = string>(opts: {
		parent: HTMLElement;
		value: T;
		options: { value: T; label: string; meta?: string }[];
		onChange: (val: T) => void;
		fullWidth?: boolean;
		mono?: boolean;
		searchable?: boolean;
		align?: 'left' | 'right';
		placeholder?: string;
	}) => { wrap: HTMLElement; button: HTMLButtonElement };

	createSegmented: <T extends string = string>(opts: {
		parent: HTMLElement;
		value: T;
		options: { value: T; label: string; icon?: string }[];
		onChange: (val: T) => void;
		fullWidth?: boolean;
	}) => HTMLElement;

	createToggle: (opts: {
		parent: HTMLElement;
		checked: boolean;
		onChange: (checked: boolean) => void;
		ariaLabel?: string;
	}) => HTMLElement;

	createSlider: (opts: {
		parent: HTMLElement;
		label: string;
		value: number;
		min: number;
		max: number;
		step?: number;
		formatValue?: (val: number) => string;
		onInput?: (val: number) => void;
		onChange: (val: number) => void;
	}) => HTMLElement;

	createIcon: (parent: HTMLElement, name: string, size?: number, cls?: string) => HTMLElement;
	setButtonContent: (btn: HTMLElement, icon: string, label: string, size?: number) => void;
	attachSuggester: (opts: {
		input: HTMLInputElement;
		anchor?: HTMLElement;
		getCandidates: () => string[];
		onSelect: (value: string) => void;
		maxItems?: number;
		cacheCandidates?: boolean;
	}) => void;

	/** Mounts Beacon's full Library-parity explorer (Saved Views, Display sliders, Sort/Group/Filter/Properties, Cards + Table). */
	renderCollectionView: (opts: BeaconSharedCollectionViewOptions) => () => void;
}

export interface BeaconAddonSettingsContext {
	container: HTMLElement;
	ui: BeaconSharedUI;
	spaces: BeaconSpaceConfig[];
	linkedSpaceIds: string[];
}

export interface BeaconAddonManifest {
	id: string;
	name: string;
	version: string;
	description: string;
	icon?: string;
	getStatusText?: () => string;
	/** Default matcher used until the user explicitly assigns Linked Spaces in Beacon Settings -> Addons. */
	defaultMatchesSpace?: (space: BeaconSpaceConfig, records: BeaconVaultRecord[]) => boolean;
	/** Renders addon settings inside Beacon's Settings -> Addons detail panel. */
	renderSettings?: (ctx: BeaconAddonSettingsContext) => (() => void) | void;
}

export interface BeaconSpaceViewContext {
	container: HTMLElement;
	studioRoot: HTMLElement;
	space: BeaconSpaceConfig;
	records: BeaconVaultRecord[];
	schema: BeaconPropertyDescriptor[];
	ui: BeaconSharedUI;
	params?: Record<string, string>;
	drilldownFilter?: BeaconDrilldownFilter | null;
	onClearDrilldown: () => void;
	onOpenInspector: (filePath: string, poolPaths?: string[]) => void;
	onNavigateView: (view: BeaconStudioViewMode) => void;
	onOpenAddonSettings: (addonId?: string) => void;
	onRefreshStudio: () => void;
}

export interface BeaconSpaceViewExtension {
	/** Globally unique ID, recommended format: `<addonId>:<viewKey>` (e.g. `myaddon:tracker`). */
	id: string;
	addonId: string;
	addonName: string;
	label: string;
	icon: string;
	subtitle?: string;
	getBadge?: (space: BeaconSpaceConfig, records: BeaconVaultRecord[]) => string | null;
	matchesSpace: (space: BeaconSpaceConfig, records: BeaconVaultRecord[]) => boolean;
	/** Optional right-aligned controls rendered inside Beacon's shared Addon Shell sub-nav bar. */
	renderHeaderActions?: (container: HTMLElement, ctx: BeaconSpaceViewContext) => (() => void) | void;
	/** Optional minimal icon-only action button(s) mounted in Beacon's Top Bar left of the Profile Avatar. */
	renderTopBarActions?: (container: HTMLElement, ctx: BeaconSpaceViewContext) => (() => void) | void;
	render: (ctx: BeaconSpaceViewContext) => (() => void) | void;
}

export interface BeaconRecordFieldsExtension {
	id: string;
	addonId: string;
	addonName: string;
	/** Recommended key prefix: `<addonId>.<fieldName>` (e.g. `myaddon.score`). Never written to YAML. */
	fields: { key: string; type: BeaconPropertyType; label?: string }[];
	matchesSpace?: (space: BeaconSpaceConfig, records: BeaconVaultRecord[]) => boolean;
	resolve: (record: BeaconVaultRecord, space: BeaconSpaceConfig) => Record<string, unknown> | null;
}

export interface BeaconIndexMetricExtension {
	/** Must start with `addon:` (e.g. `addon:myaddon:active-count`). */
	id: string;
	addonId: string;
	addonName: string;
	label: string;
	description: string;
	icon?: string;
	matchesSpace?: (space: BeaconSpaceConfig, records: BeaconVaultRecord[]) => boolean;
	compute: (ctx: { space: BeaconSpaceConfig; records: BeaconVaultRecord[] }) => {
		display: string;
		sub?: string;
		accent?: boolean;
	};
	onClick?: (ctx: {
		space: BeaconSpaceConfig;
		openAddonView: (
			addonViewId: string,
			params?: Record<string, string>,
			drilldownFilter?: BeaconDrilldownFilter | null,
		) => void;
	}) => void;
}

export interface BeaconInspectorExtension {
	id: string;
	addonId: string;
	addonName: string;
	/** Mounting slot inside the Side Inspector. `'body'` (default) renders a full section; `'hero'` mounts compact icon badges at the bottom-right corner of the Hero header. */
	slot?: 'body' | 'hero';
	matchesRecord: (record: BeaconVaultRecord, space: BeaconSpaceConfig) => boolean;
	render: (ctx: {
		container: HTMLElement;
		studioRoot: HTMLElement;
		space: BeaconSpaceConfig;
		record: BeaconVaultRecord;
		schema: BeaconPropertyDescriptor[];
		ui: BeaconSharedUI;
		onRecordMutated: () => void;
	}) => (() => void) | void;
}

export interface BeaconWidgetExtension {
	/** Must start with `addon:` (e.g. `addon:myaddon:custom-chart`). */
	id: string;
	addonId: string;
	addonName: string;
	label: string;
	description: string;
	icon: string;
	allowedSpans: (3 | 4 | 5 | 6 | 7 | 8 | 12)[];
	defaultSpan: 3 | 4 | 5 | 6 | 7 | 8 | 12;
	heightTier: 'compact' | 'standard';
	matchesSpace: (space: BeaconSpaceConfig, records: BeaconVaultRecord[]) => boolean;
	render: (ctx: {
		container: HTMLElement;
		studioRoot?: HTMLElement;
		space: BeaconSpaceConfig;
		records: BeaconVaultRecord[];
		schema: BeaconPropertyDescriptor[];
		year: number;
		month: number;
		timeScope: 'library' | 'year' | 'month';
		onOpenInspector?: (filePath: string) => void;
		onNavigateAddonView?: (addonViewId: string, params?: Record<string, string>) => void;
	}) => void;
}

export interface BeaconExtensionAPI {
	readonly version: number;
	readonly ui: BeaconSharedUI;
	registerAddon: (manifest: BeaconAddonManifest) => () => void;
	registerSpaceView: (ext: BeaconSpaceViewExtension) => () => void;
	registerRecordFields: (ext: BeaconRecordFieldsExtension) => () => void;
	registerIndexMetric: (ext: BeaconIndexMetricExtension) => () => void;
	registerInspectorSection: (ext: BeaconInspectorExtension) => () => void;
	registerWidgetType: (ext: BeaconWidgetExtension) => () => void;
	getTheme: () => BeaconThemeSnapshot;
	onThemeChange: (cb: (theme: BeaconThemeSnapshot) => void) => () => void;
	openAddonView: (
		addonViewId: string,
		params?: Record<string, string>,
		drilldownFilter?: BeaconDrilldownFilter | null,
	) => void;
	openAddonSettings: (addonId?: string) => void;
	notifyDataChanged: () => void;
}

declare global {
	interface WindowEventMap {
		'beacon:api-ready': CustomEvent<BeaconExtensionAPI>;
	}
}
