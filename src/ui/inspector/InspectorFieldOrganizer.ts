import type { App, TFile } from 'obsidian';
import type { InspectorSortMode, PropertyDescriptor, PropertyType, SpaceConfig, VaultRecord } from '../../types';
import { extractDate, formatDateUTC, toFiniteNumber } from '../../core/DateUtils';
import { FormulaEngine } from '../../core/FormulaEngine';
import { formatScaledNumber, resolvePropertyFormat } from '../../core/NumberFormat';
import { attachListDragReorder, createEditorialDropdown, createEditorialSegmented, createIcon } from '../primitives';
import { renderInspectorFieldEditor } from '../InspectorEditors';
import { MAX_PINNED_LINKS, normalizePinnedLinks } from '../InspectorLinksBar';
import { t } from '../../i18n';

export type PropertyTier = 'quick' | 'details' | 'hidden';

export const TYPE_ICONS: Record<PropertyType, string> = {
	boolean: 'check-square',
	date: 'calendar',
	list: 'list',
	number: 'hash',
	text: 'align-left',
};

const TECHNICAL_KEY_RE = /^(id|type|subtype|dataSource|.*Id|.*Url)$/i;

/** Resolves a field's display PropertyType from its schema descriptor or runtime value. */
export function resolvePropertyType(val: unknown, desc?: PropertyDescriptor): PropertyType {
	if (desc?.type) return desc.type;
	if (typeof val === 'boolean') return 'boolean';
	if (Array.isArray(val)) return 'list';
	if (typeof val === 'number') return 'number';
	if (val && extractDate(val)) return 'date';
	return 'text';
}

/** Builds a frequency-sorted per-property value pool across a Space's records for suggestions & tier heuristics. */
export function buildSpaceValuePool(records: VaultRecord[]): Map<string, string[]> {
	const counts = new Map<string, Map<string, number>>();
	for (const rec of records) {
		for (const [k, raw] of Object.entries(rec.fields)) {
			if (raw === null || raw === undefined || typeof raw === 'boolean') continue;
			let map = counts.get(k);
			if (!map) { map = new Map(); counts.set(k, map); }
			if (Array.isArray(raw)) {
				for (const item of raw) {
					const s = String(item ?? '').trim();
					if (s) map.set(s, (map.get(s) ?? 0) + 1);
				}
			} else {
				const s = String(raw).trim();
				if (s) map.set(s, (map.get(s) ?? 0) + 1);
			}
		}
	}

	const out = new Map<string, string[]>();
	for (const [k, map] of counts.entries()) {
		const sorted = [...map.entries()]
			.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
			.slice(0, 80)
			.map(([val]) => val);
		out.set(k, sorted);
	}
	return out;
}

/** Resolves the Space's Hidden / Technical property set (zero-hardcoding default heuristics if unconfigured). */
export function resolveHiddenFields(space: SpaceConfig, allKeys: Set<string>): Set<string> {
	if (Array.isArray(space.inspectorHiddenFields)) {
		return new Set(space.inspectorHiddenFields.filter(Boolean));
	}

	const roleProtected = new Set<string>(
		[
			space.roles.primaryDate,
			space.roles.rangeStartDate,
			space.features.diaryStartDate,
			space.features.diaryEndDate,
			space.features.diaryRatingField,
		].filter((x): x is string => Boolean(x)),
	);

	const hidden = new Set<string>();
	if (space.roles.coverImage) {
		hidden.add(space.roles.coverImage);
	}
	for (const pin of normalizePinnedLinks(space.pinnedLinkProperties)) {
		if (pin.property) hidden.add(pin.property);
	}
	for (const key of allKeys) {
		if (TECHNICAL_KEY_RE.test(key) && !roleProtected.has(key)) {
			hidden.add(key);
		}
	}
	return hidden;
}

/** Resolves the Space's Quick Fields spotlight list (auto-seeded from roles + low-cardinality schema fields). */
export function resolveQuickFields(
	space: SpaceConfig,
	schema: PropertyDescriptor[],
	valuePool: Map<string, string[]>,
	hiddenSet: Set<string>,
	rec: VaultRecord,
): string[] {
	if (Array.isArray(space.inspectorQuickFields)) {
		const seen = new Set<string>();
		const explicit: string[] = [];
		for (const raw of space.inspectorQuickFields) {
			const k = raw?.trim();
			if (!k || seen.has(k)) continue;
			seen.add(k);
			explicit.push(k);
		}
		return explicit;
	}

	const picked: string[] = [];
	const seen = new Set<string>();
	const schemaKeySet = new Set(schema.filter(p => p.kind === 'note').map(p => p.key));

	const tryAdd = (k?: string) => {
		if (!k || seen.has(k) || hiddenSet.has(k)) return;
		if (k.startsWith('formula.') || k.startsWith('file.')) return;
		if (!schemaKeySet.has(k) && !(k in rec.fields)) return;
		seen.add(k);
		picked.push(k);
	};

	// 1. Auto-seed from Space's configured roles
	tryAdd(space.features.diaryStartDate);
	tryAdd(space.features.diaryEndDate);
	tryAdd(space.roles.primaryDate);
	tryAdd(space.roles.rangeStartDate);
	tryAdd(space.features.diaryRatingField);

	// 2. Add up to 2 short boolean / low-cardinality status fields discovered purely from schema
	const excludeNotesProp = space.features.notesProperty?.trim();
	const candidates: { key: string; rank: number; coverage: number }[] = [];
	for (const p of schema) {
		if (p.kind !== 'note') continue;
		if (seen.has(p.key) || hiddenSet.has(p.key)) continue;
		if (p.key === space.roles.coverImage || p.key === excludeNotesProp) continue;

		if (p.type === 'boolean') {
			candidates.push({ key: p.key, rank: 0, coverage: p.coverage });
		} else if (p.type === 'text') {
			const pool = valuePool.get(p.key) ?? [];
			if (pool.length >= 1 && pool.length <= 12) {
				const hasLink = pool.some(v => /^https?:\/\//i.test(v) || v.startsWith('[['));
				const avgLen = pool.reduce((sum, v) => sum + v.length, 0) / pool.length;
				if (!hasLink && avgLen <= 22) {
					candidates.push({ key: p.key, rank: 1, coverage: p.coverage });
				}
			}
		}
	}

	candidates.sort((a, b) => a.rank - b.rank || b.coverage - a.coverage || a.key.localeCompare(b.key));
	let extrasAdded = 0;
	for (const c of candidates) {
		if (extrasAdded >= 2 || picked.length >= 6) break;
		seen.add(c.key);
		picked.push(c.key);
		extrasAdded++;
	}

	return picked;
}

/** Orders a record's property keys according to the active inspector sort mode (`note`, `type`, `alpha`). */
export function orderPropertyKeys(
	rec: VaultRecord,
	space: SpaceConfig,
	schemaMap: Map<string, PropertyDescriptor>,
	mode: InspectorSortMode,
	extraKeys: string[] = [],
): string[] {
	const rawKeys = extraKeys.length
		? [...Object.keys(rec.fields), ...extraKeys]
		: Object.keys(rec.fields);
	if (mode === 'note') {
		// Exact Obsidian YAML frontmatter order
		return rawKeys;
	}
	if (mode === 'alpha') {
		return [...rawKeys].sort((a, b) => a.localeCompare(b));
	}

	// 'type': Space date roles -> dates -> booleans -> numbers -> lists -> text -> URLs/paths
	const priorityRoles = new Set(
		[space.roles.primaryDate, space.features.diaryStartDate, space.features.diaryEndDate].filter(Boolean),
	);
	const rankOf = (key: string): number => {
		if (priorityRoles.has(key)) return 0;
		const val = rec.fields[key];
		const pType = resolvePropertyType(val, schemaMap.get(key));
		if (key === space.roles.coverImage) return 6;
		if (typeof val === 'string' && (/^https?:\/\//i.test(val) || val.trim().startsWith('[['))) return 6;
		switch (pType) {
			case 'date':    return 1;
			case 'boolean': return 2;
			case 'number':  return 3;
			case 'list':    return 4;
			default:        return 5;
		}
	};

	return rawKeys
		.map((k, idx) => ({ k, idx, rank: rankOf(k) }))
		.sort((a, b) => a.rank - b.rank || a.idx - b.idx)
		.map(x => x.k);
}

export interface OrganizeFieldsPanelParams {
	parent: HTMLElement;
	space: SpaceConfig;
	allSpaceKeysSet: Set<string>;
	effectiveQuickKeys: string[];
	effectiveQuickSet: Set<string>;
	effectiveHiddenSet: Set<string>;
	getSearch: () => string;
	setSearch: (q: string) => void;
	setScrollTop: (top: number) => void;
	persistSpace: () => void;
	renderDrawer: () => void;
}

/** Renders the inline searchable Quick | Details | Hidden property tiering panel; returns the scrollable list element. */
export function renderOrganizeFieldsPanel(params: OrganizeFieldsPanelParams): HTMLElement {
	const {
		parent,
		space,
		allSpaceKeysSet,
		effectiveQuickKeys,
		effectiveQuickSet,
		effectiveHiddenSet,
		getSearch,
		setSearch,
		setScrollTop,
		persistSpace,
		renderDrawer,
	} = params;

	const orgPanel = parent.createDiv('bc-insp-org-box bc-insp-org-panel');
	const allOrganizeKeys = [...allSpaceKeysSet].sort((a, b) => a.localeCompare(b));

	const searchWrap = orgPanel.createDiv('bc-insp-org-search-wrap');
	const orgSearchInput = searchWrap.createEl('input', {
		type: 'text',
		cls: 'bc-input bc-insp-org-search',
		placeholder: t('prop_search_ph'),
		value: getSearch(),
	});
	const orgClearBtn = searchWrap.createEl('button', {
		type: 'button',
		cls: 'bc-prop-picker-clear',
		attr: { 'aria-label': t('dp_clear') },
	});
	createIcon(orgClearBtn, 'x', 11);
	orgClearBtn.style.display = getSearch() ? '' : 'none';

	const orgList = orgPanel.createDiv('bc-insp-org-list bc-scroll');
	orgList.addEventListener('scroll', () => {
		setScrollTop(orgList.scrollTop);
	});

	const applyTierChange = (propKey: string, nextTier: PropertyTier) => {
		setScrollTop(orgList.scrollTop);
		const nextQuick = [...effectiveQuickKeys].filter(k => k !== propKey);
		const nextHidden = [...effectiveHiddenSet].filter(k => k !== propKey);
		if (nextTier === 'quick') nextQuick.push(propKey);
		else if (nextTier === 'hidden') nextHidden.push(propKey);
		space.inspectorQuickFields = nextQuick;
		space.inspectorHiddenFields = nextHidden;
		persistSpace();
		renderDrawer();
	};

	const renderOrgRows = () => {
		orgList.empty();
		const q = getSearch().trim().toLowerCase();
		const filteredKeys = q
			? allOrganizeKeys.filter(k => k.toLowerCase().includes(q))
			: allOrganizeKeys;

		if (!filteredKeys.length) {
			orgList.createDiv({ text: '—', cls: 'bc-prop-picker-empty bc-mono' });
			return;
		}

		for (const propKey of filteredKeys) {
			const row = orgList.createDiv('bc-insp-org-row');
			row.createSpan({ text: propKey, cls: 'bc-insp-org-key', attr: { title: propKey } });

			const curTier: PropertyTier = effectiveQuickSet.has(propKey)
				? 'quick'
				: effectiveHiddenSet.has(propKey)
				? 'hidden'
				: 'details';

			const seg = createEditorialSegmented<PropertyTier>({
				parent: row,
				value: curTier,
				options: [
					{ value: 'quick',   label: t('insp_tier_quick') },
					{ value: 'details', label: t('insp_tier_details') },
					{ value: 'hidden',  label: t('insp_tier_tech') },
				],
				onChange: (next) => applyTierChange(propKey, next),
			});
			seg.style.height = '22px';
			seg.style.flexShrink = '0';
			seg.querySelectorAll<HTMLElement>('.bc-seg-item').forEach(b => {
				b.style.height = '20px';
				b.style.minHeight = '20px';
				b.style.padding = '0 6px';
				b.style.fontSize = '10px';
			});
		}
	};

	orgSearchInput.addEventListener('input', () => {
		const next = orgSearchInput.value;
		setSearch(next);
		setScrollTop(0);
		orgClearBtn.style.display = next ? '' : 'none';
		renderOrgRows();
		orgList.scrollTop = 0;
	});
	orgClearBtn.onclick = (e) => {
		e.stopPropagation();
		setSearch('');
		setScrollTop(0);
		orgSearchInput.value = '';
		orgClearBtn.style.display = 'none';
		renderOrgRows();
		orgList.scrollTop = 0;
		orgSearchInput.focus({ preventScroll: true });
	};

	renderOrgRows();
	return orgList;
}

export interface QuickFieldsGridParams {
	parent: HTMLElement;
	app: App;
	rec: VaultRecord;
	space: SpaceConfig;
	schemaMap: Map<string, PropertyDescriptor>;
	effectiveQuickKeys: string[];
	normalizedPins: { property: string }[];
	valuePool: Map<string, string[]>;
	writeProp: (key: string, nextValue: unknown, rerenderSelf?: boolean) => Promise<void>;
	makeTogglePinLink: (key: string) => () => void;
	bindListChipDrill: (valCol: HTMLElement, key: string, propType: PropertyType) => void;
	persistSpace: () => void;
	renderDrawer: () => void;
	onOpenWikilink?: (file: TFile) => void;
	resolveWikilinkSpaceName?: (file: TFile) => string | null;
}

/** Renders the 2-column Quick Fields spotlight grid with drag-reorder and inline property editors. */
export function renderQuickFieldsGrid(params: QuickFieldsGridParams): void {
	const {
		parent,
		app,
		rec,
		space,
		schemaMap,
		effectiveQuickKeys,
		normalizedPins,
		valuePool,
		writeProp,
		makeTogglePinLink,
		bindListChipDrill,
		persistSpace,
		renderDrawer,
		onOpenWikilink,
		resolveWikilinkSpaceName,
	} = params;

	if (effectiveQuickKeys.length === 0) return;

	const cols: 2 | 3 | 4 = space.inspectorQuickCols === 3 || space.inspectorQuickCols === 4
		? space.inspectorQuickCols
		: 2;
	const quickGrid = parent.createDiv('bc-insp-quick-grid');
	quickGrid.dataset.cols = String(cols);
	const canDragQuick = effectiveQuickKeys.length > 1;
	let draggedQuickKey: string | null = null;

	for (const key of effectiveQuickKeys) {
		const val = rec.fields[key];
		const desc = schemaMap.get(key);
		const propType = resolvePropertyType(val, desc);

		const card = quickGrid.createDiv('bc-insp-quick-card');
		if (propType === 'list') {
			card.style.gridColumn = '1 / -1';
		} else if (propType === 'date') {
			card.addClass('is-date');
		}

		const cardHead = card.createDiv('bc-insp-quick-lbl');
		cardHead.style.display = 'flex';
		cardHead.style.alignItems = 'center';
		cardHead.style.gap = '5px';

		if (canDragQuick) {
			createIcon(cardHead, 'grip-vertical', 11, 'bc-drag-grip bc-insp-quick-grip');
		}
		const typeIco = createIcon(cardHead, TYPE_ICONS[propType], 12, 'bc-insp-type-icon');
		typeIco.title = propType;
		const kLbl = cardHead.createSpan({ text: key, attr: { title: key } });
		kLbl.style.overflow = 'hidden';
		kLbl.style.textOverflow = 'ellipsis';
		kLbl.style.whiteSpace = 'nowrap';
		kLbl.style.flex = '1';
		kLbl.style.minWidth = '0';

		if (propType === 'number') {
			const fmt = resolvePropertyFormat(space, key);
			const num = toFiniteNumber(val);
			if (fmt && (fmt.mode !== 'raw' || Boolean(fmt.unit)) && num !== null) {
				cardHead.createSpan({
					text: `= ${formatScaledNumber(num, fmt)}`,
					cls: 'bc-insp-quick-fmt-hint bc-mono',
					attr: { title: `${key} = ${formatScaledNumber(num, fmt)}` },
				});
			}
		}

		const valCol = card.createDiv('bc-insp-val-col');

		if (canDragQuick) {
			attachListDragReorder({
				el: card,
				container: quickGrid,
				id: key,
				getDraggedId: () => draggedQuickKey,
				setDraggedId: (id) => { draggedQuickKey = id; },
				onReorder: (fromKey, toKey) => {
					const next = [...effectiveQuickKeys];
					const fromIdx = next.indexOf(fromKey);
					const toIdx = next.indexOf(toKey);
					if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return;
					const [moved] = next.splice(fromIdx, 1);
					next.splice(toIdx, 0, moved);
					space.inspectorQuickFields = next;
					persistSpace();
					renderDrawer();
				},
			});
			valCol.addEventListener('mousedown', (e) => {
				if ((e.target as HTMLElement | null)?.closest('input, textarea, button, [contenteditable]')) {
					card.draggable = false;
				}
			});
			const restoreDraggable = () => {
				if (!draggedQuickKey) card.draggable = true;
			};
			card.addEventListener('mouseup', restoreDraggable);
			card.addEventListener('mouseleave', restoreDraggable);
		}

		const isLinkPinned = normalizedPins.some(p => p.property === key);
		const pinLimitReached = !isLinkPinned && normalizedPins.length >= MAX_PINNED_LINKS;
		renderInspectorFieldEditor({
			valCol,
			propKey: key,
			propType,
			val,
			valuePool,
			writeProp,
			isLinkPinned,
			pinLimitReached,
			onTogglePinLink: makeTogglePinLink(key),
			app,
			sourcePath: rec.filePath,
			onOpenWikilink,
			resolveWikilinkSpaceName,
		});
		// Ensure numeric inputs inside compact 2-column quick cards fit cleanly
		if (propType === 'number') {
			const numInp = valCol.querySelector<HTMLInputElement>('input[type="number"]');
			if (numInp) {
				numInp.style.width = '100%';
				numInp.style.textAlign = 'left';
			}
		}
		bindListChipDrill(valCol, key, propType);
	}
}

export interface InspectorFieldSectionsParams {
	body: HTMLElement;
	app: App;
	rec: VaultRecord;
	space: SpaceConfig;
	schema: PropertyDescriptor[];
	valuePool: Map<string, string[]>;
	draftKeysByFile: Map<string, Set<string>>;
	curSortMode: InspectorSortMode;
	organizeOpen: boolean;
	technicalExpanded: boolean;
	getOrganizeSearch: () => string;
	setOrganizeSearch: (q: string) => void;
	setOrganizeScrollTop: (top: number) => void;
	onToggleOrganize: () => void;
	onChangeSortMode: (mode: InspectorSortMode) => void;
	onSetTechnicalExpanded: (expanded: boolean) => void;
	writeProp: (key: string, nextValue: unknown, rerenderSelf?: boolean) => Promise<void>;
	persistSpace: () => void;
	renderDrawer: () => void;
	closeInspector: () => void;
	onDrillToRecords?: (spaceId: string, field: string, value: string | null) => void;
	onOpenWikilink?: (file: TFile) => void;
	resolveWikilinkSpaceName?: (file: TFile) => string | null;
}

/**
 * Renders Layer 2 (Quick Fields + Organize Panel) and Layer 3 (Clean Details + Formulas + Technical Accordion).
 * Returns the active Organize list element (when open) so scroll position can be restored.
 */
export function renderInspectorFieldSections(params: InspectorFieldSectionsParams): HTMLElement | null {
	const {
		body,
		app,
		rec,
		space,
		schema,
		valuePool,
		draftKeysByFile,
		curSortMode,
		organizeOpen,
		technicalExpanded,
		getOrganizeSearch,
		setOrganizeSearch,
		setOrganizeScrollTop,
		onToggleOrganize,
		onChangeSortMode,
		onSetTechnicalExpanded,
		writeProp,
		persistSpace,
		renderDrawer,
		closeInspector,
		onDrillToRecords,
		onOpenWikilink,
		resolveWikilinkSpaceName,
	} = params;

	const schemaMap = new Map(schema.map(s => [s.key, s]));
	const draftKeys = draftKeysByFile.get(rec.filePath) ?? new Set<string>();
	const extraDraftKeys = [...draftKeys].filter(k => !(k in rec.fields));
	const allOrderedKeys = orderPropertyKeys(rec, space, schemaMap, curSortMode, extraDraftKeys);

	const allSpaceKeysSet = new Set<string>();
	for (const p of schema) {
		if (p.kind === 'note') allSpaceKeysSet.add(p.key);
	}
	for (const k of allOrderedKeys) allSpaceKeysSet.add(k);
	for (const k of space.inspectorQuickFields ?? []) if (k) allSpaceKeysSet.add(k);
	for (const k of space.inspectorHiddenFields ?? []) if (k) allSpaceKeysSet.add(k);

	const effectiveHiddenSet = resolveHiddenFields(space, allSpaceKeysSet);
	const effectiveQuickKeys = resolveQuickFields(space, schema, valuePool, effectiveHiddenSet, rec);
	const effectiveQuickSet = new Set(effectiveQuickKeys);
	for (const qk of effectiveQuickKeys) effectiveHiddenSet.delete(qk);

	const detailKeys = allOrderedKeys.filter(k => !effectiveQuickSet.has(k) && !effectiveHiddenSet.has(k));
	const technicalKeys = allOrderedKeys.filter(k => !effectiveQuickSet.has(k) && effectiveHiddenSet.has(k));
	const normalizedPins = normalizePinnedLinks(space.pinnedLinkProperties);

	const bindListChipDrill = (valCol: HTMLElement, key: string, propType: PropertyType) => {
		if (!onDrillToRecords || propType !== 'list') return;
		valCol.querySelectorAll<HTMLElement>('.bc-insp-chip').forEach((chip) => {
			const lbl = chip.firstElementChild as HTMLElement | null;
			if (!lbl || lbl.classList.contains('bc-wikilink-chip')) return;
			const tagVal = lbl.textContent?.trim();
			if (tagVal) {
				lbl.style.cursor = 'pointer';
				lbl.title = t('chart_click_filter');
				lbl.addEventListener('click', (e) => {
					e.stopPropagation();
					closeInspector();
					onDrillToRecords(space.id, key, tagVal);
				});
			}
		});
	};

	const makeTogglePinLink = (key: string) => () => {
		const cur = normalizePinnedLinks(space.pinnedLinkProperties);
		if (cur.some(p => p.property === key)) {
			space.pinnedLinkProperties = cur.filter(p => p.property !== key);
		} else if (cur.length < MAX_PINNED_LINKS) {
			space.pinnedLinkProperties = [...cur, { property: key }];
		}
		persistSpace();
		renderDrawer();
	};

	const renderPropRow = (parent: HTMLElement, key: string) => {
		const val = rec.fields[key];
		const propType = resolvePropertyType(val, schemaMap.get(key));
		const row = parent.createDiv('bc-inspector-prop-row');

		const keyWrap = row.createDiv('bc-insp-key');
		const typeIco = createIcon(keyWrap, TYPE_ICONS[propType], 13, 'bc-insp-type-icon');
		typeIco.title = propType;
		const kText = keyWrap.createSpan({ text: key, attr: { title: key } });
		kText.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';

		const valCol = row.createDiv('bc-insp-val-col');
		const isLinkPinned = normalizedPins.some(p => p.property === key);
		renderInspectorFieldEditor({
			valCol,
			propKey: key,
			propType,
			val,
			valuePool,
			writeProp,
			isLinkPinned,
			pinLimitReached: !isLinkPinned && normalizedPins.length >= MAX_PINNED_LINKS,
			onTogglePinLink: makeTogglePinLink(key),
			app,
			sourcePath: rec.filePath,
			onOpenWikilink,
			resolveWikilinkSpaceName,
		});
		bindListChipDrill(valCol, key, propType);
	};

	// ── LAYER 2: Quick Fields + Organize Panel ─────────────────────────────
	const quickSec = body.createDiv('bc-insp-quick-section');
	const quickHead = quickSec.createDiv('bc-insp-sec-head');

	const quickLbl = quickHead.createSpan({ text: t('insp_quick_fields'), cls: 'bc-mono' });
	quickLbl.style.cssText = 'font-size:11px;text-transform:uppercase;letter-spacing:0.06em;color:var(--bc-ink-faint);';

	const quickTools = quickHead.createDiv('bc-insp-quick-tools');
	const curCols: 2 | 3 | 4 = space.inspectorQuickCols === 3 || space.inspectorQuickCols === 4
		? space.inspectorQuickCols
		: 2;
	const colsSeg = createEditorialSegmented<string>({
		parent: quickTools,
		value: String(curCols),
		options: [
			{ value: '2', label: '2' },
			{ value: '3', label: '3' },
			{ value: '4', label: '4' },
		],
		onChange: (nextVal) => {
			const parsed = Number(nextVal);
			if (parsed === 2 || parsed === 3 || parsed === 4) {
				space.inspectorQuickCols = parsed;
				persistSpace();
				renderDrawer();
			}
		},
	});
	colsSeg.addClass('bc-insp-quick-cols-seg');
	colsSeg.title = t('insp_quick_cols');

	const orgBtn = quickTools.createEl('button', {
		type: 'button',
		cls: `bc-btn bc-btn-ghost bc-mono${organizeOpen ? ' is-active' : ''}`,
	});
	createIcon(orgBtn, 'sliders-horizontal', 12);
	orgBtn.createSpan({ text: t('insp_organize') });
	orgBtn.style.cssText = 'height:24px;min-height:24px;font-size:11px;padding:0 8px;';
	if (organizeOpen) {
		orgBtn.style.color = 'var(--bc-accent)';
		orgBtn.style.borderColor = 'var(--bc-accent)';
	}
	orgBtn.onclick = onToggleOrganize;

	const orgListEl = organizeOpen
		? renderOrganizeFieldsPanel({
			parent: quickSec,
			space,
			allSpaceKeysSet,
			effectiveQuickKeys,
			effectiveQuickSet,
			effectiveHiddenSet,
			getSearch: getOrganizeSearch,
			setSearch: setOrganizeSearch,
			setScrollTop: setOrganizeScrollTop,
			persistSpace,
			renderDrawer,
		})
		: null;

	renderQuickFieldsGrid({
		parent: quickSec,
		app,
		rec,
		space,
		schemaMap,
		effectiveQuickKeys,
		normalizedPins,
		valuePool,
		writeProp,
		makeTogglePinLink,
		bindListChipDrill,
		persistSpace,
		renderDrawer,
		onOpenWikilink,
		resolveWikilinkSpaceName,
	});

	// ── LAYER 3: Clean Details + Collapsible Technical & Links ─────────────
	const propsSec = body.createDiv('bc-insp-details-section');
	const secHead = propsSec.createDiv();
	secHead.style.cssText = 'display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px;padding-bottom:8px;border-bottom:1.5px solid var(--bc-border-strong);';

	const secLbl = secHead.createSpan({ text: t('insp_details'), cls: 'bc-mono' });
	secLbl.style.cssText = 'font-size:11px;text-transform:uppercase;letter-spacing:0.06em;color:var(--bc-ink-faint);';

	const secTools = secHead.createDiv();
	secTools.style.cssText = 'display:flex;align-items:center;gap:6px;';

	const sortSeg = createEditorialSegmented<InspectorSortMode>({
		parent: secTools,
		value: curSortMode,
		options: [
			{ value: 'note',  label: t('insp_sort_note') },
			{ value: 'type',  label: t('insp_sort_type') },
			{ value: 'alpha', label: t('insp_sort_alpha') },
		],
		onChange: onChangeSortMode,
	});
	sortSeg.style.height = '24px';
	sortSeg.querySelectorAll<HTMLElement>('.bc-seg-item').forEach(b => {
		b.style.cssText = 'height:22px;min-height:22px;padding:0 7px;font-size:10px;';
	});

	const missingSpaceProps = schema.filter(
		p => p.kind === 'note' && !(p.key in rec.fields) && !draftKeys.has(p.key) && !effectiveQuickSet.has(p.key),
	);
	if (missingSpaceProps.length) {
		const addDd = createEditorialDropdown({
			parent: secTools,
			align: 'right',
			searchable: missingSpaceProps.length > 6,
			value: '',
			placeholder: t('inspector_add_prop'),
			options: missingSpaceProps.map(p => ({ value: p.key, label: p.key, meta: p.type })),
			onChange: (propKey) => {
				if (effectiveHiddenSet.has(propKey)) onSetTechnicalExpanded(true);
				const desc = schemaMap.get(propKey);
				if (desc?.type === 'boolean' || desc?.type === 'date' || desc?.type === 'list') {
					const defaultVal = desc.type === 'boolean' ? false : desc.type === 'list' ? [] : formatDateUTC(new Date());
					void writeProp(propKey, defaultVal);
				} else {
					let staged = draftKeysByFile.get(rec.filePath);
					if (!staged) {
						staged = new Set<string>();
						draftKeysByFile.set(rec.filePath, staged);
					}
					staged.add(propKey);
					renderDrawer();
				}
			},
		});
		addDd.button.style.cssText = 'height:24px;min-height:24px;font-size:11px;';
	}

	for (const key of detailKeys) renderPropRow(propsSec, key);

	for (const [fName] of Object.entries(space.formulas ?? {})) {
		const fKey = `formula.${fName}`;
		const val = FormulaEngine.getRecordValue(rec, fKey, space.formulas);
		const row = propsSec.createDiv('bc-inspector-prop-row');
		row.createSpan({ text: `ƒ ${fKey}`, cls: 'bc-mono' }).style.cssText = 'font-size:12px;color:var(--bc-accent);';
		row.createSpan({ text: String(val ?? '—'), cls: 'bc-mono' }).style.cssText = 'font-size:12px;color:var(--bc-accent);';
	}

	if (technicalKeys.length > 0) {
		let expanded = technicalExpanded;
		const techWrap = body.createDiv('bc-insp-tech-section');
		const techToggle = techWrap.createEl('button', {
			type: 'button',
			cls: 'bc-insp-tech-toggle',
			attr: { 'aria-expanded': String(expanded) },
		});
		techToggle.createSpan({ text: `${t('insp_technical')} (${technicalKeys.length})` });
		const chevWrap = techToggle.createSpan();
		chevWrap.style.cssText = 'display:inline-flex;align-items:center;';
		createIcon(chevWrap, expanded ? 'chevron-down' : 'chevron-right', 13);

		const techBody = techWrap.createDiv('bc-insp-tech-body');
		techBody.style.display = expanded ? '' : 'none';
		for (const key of technicalKeys) renderPropRow(techBody, key);

		techToggle.onclick = () => {
			expanded = !expanded;
			onSetTechnicalExpanded(expanded);
			techToggle.setAttribute('aria-expanded', String(expanded));
			chevWrap.empty();
			createIcon(chevWrap, expanded ? 'chevron-down' : 'chevron-right', 13);
			techBody.style.display = expanded ? '' : 'none';
		};
	}

	return orgListEl;
}
