import type { FilterGroup, FilterRule, GroupByConfig, SortRule, TableSummaryType } from './records';
import type { IndexMetricConfig, NumberFormatConfig, WidgetConfig, WidgetSpan } from './widgets';

export type ThemeMode = 'dark' | 'light';
export type LocaleCode = 'en' | 'tr';
export type StudioViewMode = 'home' | 'dashboard' | 'records' | 'calendar' | 'diary' | 'notes' | 'tags' | 'profile' | 'settings' | 'addon';
export type TimeScope = 'library' | 'year' | 'month';
export type BackgroundMode = 'default' | 'solid' | 'gradient';
export type GradientStyle = 'top-glow' | 'diagonal' | 'radial';
export type InspectorSortMode = 'note' | 'type' | 'alpha';
export type SeasonTheme = 'default' | 'winter' | 'autumn' | 'spring' | 'summer';
export type CalendarLayoutMode = 'grid' | 'agenda' | 'list';
export type CalendarDimMode = 'show' | 'fade' | 'hide';
export type DiaryLayoutMode = 'ledger' | 'posters';
export type NotesSourceMode = 'heading' | 'property' | 'body';
export type ListPaginationMode = 'scroll' | 'pagination';
export type NotesLayoutMode = 'feed' | 'grid';
export type TagsViewMode = 'dense' | 'cards';
export type HomeBlockType = 'ytd' | 'custom_shelf' | 'in_progress' | 'upcoming' | 'recent' | 'on_this_day' | 'last_30_days' | 'pinned_view' | 'pinned_widget';
export type HomeShelfRuleMode = 'date_span' | 'date_upcoming' | 'date_recent' | 'date_on_this_day' | 'property_match' | 'all';
export type HomeShelfFilterOp = 'is' | 'is_not' | 'contains' | 'not_empty';
export type BlockWidth = 'full' | 'half';

export type HomeHeroPreset = 'total' | 'logged_year' | 'in_progress' | 'avg_rating';
export type ProfileBentoPreset = 'about' | 'progress' | 'last_logged' | 'top_category';

export interface HomeHeroMetric {
	id: string;
	preset?: HomeHeroPreset;       // Built-in dynamic preset (default 4 tiles)
	metric?: IndexMetricConfig;    // Custom Stats IndexMetricConfig (Sum, Avg, %, Formula, Duration, etc.)
}

export interface ProfileBentoItem {
	id: string;
	preset?: ProfileBentoPreset;   // Built-in Profile preset (default 4 cards)
	field?: string;                // Optional property override (e.g. per-card category for top_category)
	metric?: IndexMetricConfig;    // Custom Stats IndexMetricConfig
}

export interface PosterDisplayConfig {
	cardSize: number;              // 100 – 220px
	imageFit: 'cover' | 'contain';
	aspectRatio: number;           // 0.60 – 2.00 (height / width)
}

export interface HomeBlockConfig {
	id: string;
	type: HomeBlockType;
	title?: string;
	viewId?: string;               // For pinned_view
	ruleMode?: HomeShelfRuleMode;  // Universal shelf data rule (date_span | date_upcoming | date_recent | property_match | all)
	startDateField?: string;       // For date_span (any date property)
	endDateField?: string;         // For date_span (any date property)
	dateField?: string;            // For date_upcoming / date_recent / last_30_days
	filterProp?: string;           // For property_match (any bool/text/list/number field)
	filterOp?: HomeShelfFilterOp;  // is | is_not | contains | not_empty
	filterVal?: string;            // Expected value when filterProp is set
	sortField?: string;            // Optional sort override ('' = auto, '__title', '__mtime', or any property)
	sortDir?: 'asc' | 'desc';      // Sort direction
	limit?: number;                // 6 | 8 | 10 | 12 | 16 | 24 cards per shelf
	width?: BlockWidth;            // Full (100%) or Half (50% side-by-side)
}

export interface ProfileConfig {
	displayName: string;
	bio?: string;
	avatarPath?: string;           // Vault image path or URL
	bannerPath?: string;           // Vault image path or URL
	bannerFocusY?: number;         // 0..100 vertical focal point %
	showBanner?: boolean;          // Default: true
}

export interface AmbientConfig {
	season: SeasonTheme;
	animated: boolean;
}

export interface CalendarDimRule {
	property: string;
	value: string;                 // 'true' | 'false' | exact category text
	mode: CalendarDimMode;
}

export interface CanvasBackgroundConfig {
	mode: BackgroundMode;
	colorA: string;
	colorB: string;
	style: GradientStyle;
	intensity: number; // 0.10 .. 0.75
}

export type SpaceSourceMode = 'folder' | 'tag' | 'property';

export interface SpaceSourceConfig {
	mode: SpaceSourceMode;
	value: string;                 // e.g. "Work/Projects", "#journal", or "type=invoice"
	propertyKey?: string;          // Used when mode === 'property'
	propertyValue?: string;        // Used when mode === 'property'
	extraFilters?: FilterGroup;
}

export interface SpaceFieldRoles {
	primaryDate?: string;          // Discovered date property (default for Year/Month, Calendar, Diary)
	rangeStartDate?: string;       // Optional start date property (unlocks spans, proration, Diary In Progress)
	coverImage?: string;           // Discovered cover/image property (default for Cards & Inspector)
	periodFilter?: FilterRule;     // Optional inclusion filter for Year/Month scopes
}

export interface SpaceFeatures {
	calendarEnabled: boolean;      // Default: true
	diaryEnabled: boolean;         // Default: false (opt-in per Space)
	diaryShowInProgress?: boolean; // Default: true (opt-out per Space)
	diaryStartDate?: string;       // Dedicated History start date (e.g. startDate)
	diaryEndDate?: string;         // Dedicated History completion/entry date (e.g. endDate)
	diaryDisplayFields?: string[]; // Up to 3 user-chosen metadata columns on History rows
	diaryLayout?: DiaryLayoutMode; // 'ledger' (default) | 'posters'
	diaryRatingField?: string;     // Dynamic discovered numeric rating field (e.g. personalRating)
	diaryRatingScale?: number;     // Max rating scale (5 | 10 | 100 | custom) -> normalized to 5★
	diaryPosterStyle?: PosterDisplayConfig; // Optional Space override for Poster History cards
	notesEnabled?: boolean;        // Default: false (opt-in per Space)
	notesSourceMode?: NotesSourceMode; // 'heading' | 'property' | 'body'
	notesHeading?: string;         // Markdown heading title (e.g. "Notes", "Review")
	notesProperty?: string;        // Frontmatter text property when notesSourceMode === 'property'
	notesLayout?: NotesLayoutMode; // 'feed' (default) | 'grid'
	notesPosterStyle?: PosterDisplayConfig; // Optional Space override for Notes covers
	notesShowCovers?: boolean;     // Default: true
	tagsEnabled?: boolean;         // Default: true (opt-out per Space)
	tagsProperties?: string[];     // User-pinned taxonomy properties in Tags view
	tagsViewMode?: TagsViewMode;   // 'dense' (default) | 'cards'
}

export type BaseLayoutType = 'cards' | 'table';

export interface SavedBaseView {
	id: string;
	name: string;
	layout: BaseLayoutType;
	cardSize: number;              // 130 – 320px
	imageProperty: string;         // '' for none
	imageFit: 'cover' | 'contain';
	aspectRatio: number;           // 0.55 – 2.00 (height / width)
	sorts: SortRule[];
	groupBy?: GroupByConfig;
	filters: FilterGroup;          // "This view" filter scope
	visibleProperties: string[];   // Ordered visible columns / card fields
	propertiesInitialized?: boolean; // Distinguishes untouched defaults from intentional Hide All ([])
	summaries?: Record<string, TableSummaryType>;
}

export interface DashboardTabConfig {
	id: string;
	name: string;
	widgets: WidgetConfig[];
	indexStrip: IndexMetricConfig[];
	filter?: FilterGroup;          // Optional tab-scoped filter applied to all widgets & KPIs in this tab
	drillTarget?: string;          // Optional tab-level default Click-Opens view ('records'/undefined = Library, or active Addon Space View ID)
}

export interface PinnedLinkConfig {
	property: string;
	label?: string;
}

export interface SpaceConfig {
	id: string;
	name: string;
	source: SpaceSourceConfig;
	roles: SpaceFieldRoles;
	features: SpaceFeatures;
	globalFilters: FilterGroup;    // "All views" filter scope for this Space
	formulas: Record<string, string>; // Space-scoped reusable formula.* definitions
	propertyFormats?: Record<string, NumberFormatConfig>; // Space-wide read-only display formatters per property
	indexStrip: IndexMetricConfig[]; // Legacy primary strip (synced with dashboardTabs[0])
	widgets: WidgetConfig[];         // Legacy primary widgets (migrated into dashboardTabs)
	dashboardTabs?: DashboardTabConfig[]; // User-defined Dashboard sub-tabs (zero hardcoded tabs)
	activeDashboardTabId?: string;
	baseViews: SavedBaseView[];
	activeBaseViewId?: string;
	calendarDateField?: string;    // User's last selected date field in Calendar view
	secondaryDateField?: string;   // Optional secondary date layer rendered in Calendar (undefined/'' = none)
	calendarShowCovers?: boolean;
	calendarLayout?: CalendarLayoutMode;
	calendarHideEmptyDays?: boolean; // Default: false (all days 1..31 visible, toggle to hide)
	calendarSidebarCollapsed?: boolean;
	calendarMetaFields?: string[];   // Up to 2 optional metadata fields on Calendar cards/rows
	calendarDimRule?: CalendarDimRule;
	calendarPosterStyle?: PosterDisplayConfig; // Optional Space override for Calendar poster cards
	pinnedFavorites?: string[];      // Up to 6 pinned record filePaths (zero YAML required)
	homePinnedViewIds?: string[];    // Legacy SavedBaseView ids (auto-migrated into homeBlocks)
	homeShowYtd?: boolean;           // Active toggle for the Home Dashboard YTD progress strip (default: true)
	homeBlocks?: HomeBlockConfig[];  // User-customizable Home Dashboard poster shelves
	homeHeroMetrics?: HomeHeroMetric[]; // Optional 1–6 customizable hero KPI tiles (default: 4 built-in presets)
	homeWidgets?: WidgetConfig[];    // Full Stats Widget Engine widgets embedded on Dashboard!
	homePosterStyle?: PosterDisplayConfig; // Optional Space override for Home Dashboard shelf cards
	profileWidgets?: WidgetConfig[]; // Full Stats Widget Engine widgets embedded on Profile!
	profileBentoItems?: ProfileBentoItem[]; // Optional 1–6 customizable Profile Bento cards (default: 4 built-in presets)
	profileShowBento?: boolean;      // Default: true
	profileShowFavorites?: boolean;  // Default: true
	profileCategoryField?: string;   // Optional field for Profile Bento Top Category card
	pinnedLinkProperties?: (string | PinnedLinkConfig)[]; // Up to 6 user-pinned URL properties with optional custom labels
	inspectorPinnedReadouts?: string[]; // Up to 4 user-pinned formatted readout properties/formulas in SideInspector
	inspectorQuickCols?: 2 | 3 | 4; // Quick Fields grid column count (default: 2)
	inspectorQuickFields?: string[]; // Custom Spotlight / Quick Fields in SideInspector v2
	inspectorHiddenFields?: string[]; // Custom Technical / Hidden Fields in SideInspector v2
}

export interface OverviewPinRef {
	spaceId: string;
	widgetId: string;
	spanOverride?: WidgetSpan;
}

export type OverviewBuiltinId = 'archive_mix' | 'cross_activity' | 'unified_heatmap';

export interface OverviewBuiltinCardConfig {
	id: OverviewBuiltinId;
	span: WidgetSpan;
	hidden?: boolean;
	viewMode?: 'bar' | 'donut';
}

export interface StatsOverviewConfig {
	builtins: OverviewBuiltinCardConfig[];
	dateSourceBySpace?: Record<string, string>; // '' = auto, '__none__' = exclude, or property key
}

export const DEFAULT_OVERVIEW_BUILTINS: OverviewBuiltinCardConfig[] = [
	{ id: 'archive_mix', span: 4, viewMode: 'donut' },
	{ id: 'cross_activity', span: 8 },
	{ id: 'unified_heatmap', span: 12 },
];

export interface SavedDashboardTemplate {
	id: string;
	name: string;
	widgets: WidgetConfig[];
	indexStrip: IndexMetricConfig[];
}

export interface AddonUserConfig {
	enabled: boolean;
	/** When undefined, Beacon uses the addon's default space matcher; when set, explicitly restricts to these space IDs. */
	linkedSpaceIds?: string[];
}

export interface BeaconSettings {
	schemaVersion: number;
	themeMode: ThemeMode;
	locale: LocaleCode;
	accentHex: string;             // User custom accent color (default: #C4452B editorial vermilion)
	background: CanvasBackgroundConfig;
	hideViewHeader: boolean;       // Hide Obsidian's native .view-header bar on Beacon leaf
	inspectorSortMode?: InspectorSortMode; // Side Inspector property ordering ('note' | 'type' | 'alpha')
	listNavigationMode?: ListPaginationMode; // 'scroll' (default) | 'pagination'
	listPageSize?: number;         // 24 | 48 | 96 | 120 (default: 48)
	spaces: SpaceConfig[];         // Starts EMPTY ([]) — zero hardcoded tabs!
	activeSpaceId: string;         // Active space.id (empty when no spaces exist)
	addonConfig?: Record<string, AddonUserConfig>; // Per-addon enabled state & linked Spaces managed by Beacon
	activeView: StudioViewMode;
	activeTimeScope: TimeScope;
	activeYear: number;
	activeMonth: number;           // 1..12
	overviewPins: OverviewPinRef[];
	statsOverview?: StatsOverviewConfig;
	customTemplates?: SavedDashboardTemplate[];
	headerTabs?: StudioViewMode[];   // User-customized top bar tabs (default: home, records, calendar, dashboard)
	profile?: ProfileConfig;
	ambient?: AmbientConfig;
}

export const DEFAULT_HEADER_TABS: StudioViewMode[] = ['home', 'records', 'calendar', 'dashboard'];

export const DEFAULT_PROFILE: ProfileConfig = {
	displayName: 'Explorer',
	bio: '',
	avatarPath: '',
	bannerPath: '',
	bannerFocusY: 35,
	showBanner: true,
};

export const DEFAULT_AMBIENT: AmbientConfig = {
	season: 'default',
	animated: true,
};

export const DEFAULT_BACKGROUND: CanvasBackgroundConfig = {
	mode: 'default',
	colorA: '#1E1A17',
	colorB: '#131920',
	style: 'top-glow',
	intensity: 0.35,
};

export const DEFAULT_SETTINGS: BeaconSettings = {
	schemaVersion: 2,
	themeMode: 'dark',
	locale: 'en',
	accentHex: '#C4452B',
	background: { ...DEFAULT_BACKGROUND },
	hideViewHeader: true,
	inspectorSortMode: 'note',
	listNavigationMode: 'scroll',
	listPageSize: 48,
	spaces: [],
	activeSpaceId: '',
	activeView: 'home',
	activeTimeScope: 'year',
	activeYear: new Date().getUTCFullYear(),
	activeMonth: new Date().getUTCMonth() + 1,
	overviewPins: [],
	customTemplates: [],
	headerTabs: [...DEFAULT_HEADER_TABS],
	profile: { ...DEFAULT_PROFILE },
	ambient: { ...DEFAULT_AMBIENT },
};
