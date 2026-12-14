import type { App } from 'obsidian';
import type { BeaconSettings, SpaceConfig } from '../types';
import type { SpaceIndex } from '../core/SpaceIndex';
import { setButtonContent } from '../ui/primitives';
import { formatLocaleNumber, t } from '../i18n';
import { cloneSpaceConfig, openSpaceWizardModal } from './spaces/SpaceWizardModal';
import { renderSpaceGeneralSubTab } from './spaces/SpaceGeneralSubTab';
import { renderSpaceModulesSubTab } from './spaces/SpaceModulesSubTab';
import { renderSpaceFormulasSubTab } from './spaces/SpaceFormulasSubTab';

export type SpaceSubTabId = 'general' | 'modules' | 'formulas';

export interface SpacesTabParams {
	parent: HTMLElement;
	app: App;
	settings: BeaconSettings;
	spaceIndex: SpaceIndex;
	editingSpaceId: string | null;
	activeSubTab: SpaceSubTabId;
	onSelectSubTab: (tab: SpaceSubTabId) => void;
	onSelectSpace: (id: string | null) => void;
	rerender: () => void;
	onSave: (fullRefresh?: boolean) => Promise<void>;
}

/**
 * Renders the Spaces Master-Detail tab (Unified Settings Studio v2):
 * Sticky left Space list + right unified Studio Card with fixed header and 3 sub-tabs
 * (General | Modules | Formulas & Schema).
 */
export function renderSpacesTab(params: SpacesTabParams): void {
	const {
		parent, app, settings, spaceIndex, editingSpaceId,
		activeSubTab, onSelectSubTab, onSelectSpace, rerender, onSave,
	} = params;

	const sec = parent.createDiv('bc-settings-section');

	// Page Header
	const head = sec.createDiv('bc-settings-head');
	const headLeft = head.createDiv('bc-settings-head-left');
	const h2 = headLeft.createDiv({ text: t('set_spaces_heading'), cls: 'bc-display' });
	h2.style.cssText = 'margin:0;font-size:21px;line-height:1.2;';
	headLeft.createDiv({ text: t('set_spaces_sub'), cls: 'bc-settings-sub' });

	const addBtn = head.createEl('button', {
		type: 'button',
		text: t('set_new_space'),
		cls: 'bc-btn bc-btn-accent',
	});
	addBtn.style.cssText = 'height:30px;min-height:30px;';
	addBtn.onclick = () => {
		const studioRoot = (parent.closest('.beacon-root') as HTMLElement | null) ?? parent.ownerDocument.body;
		openSpaceWizardModal({ studioRoot, app, settings, spaceIndex, onSelectSpace, rerender, onSave });
	};

	const layout = sec.createDiv('bc-spaces-layout');
	const listCol = layout.createDiv('bc-spaces-list');
	const editorCard = layout.createDiv('bc-set-card');

	if (!settings.spaces.length) {
		const empty = listCol.createDiv({ text: t('set_no_spaces'), cls: 'bc-mono' });
		empty.style.cssText = 'padding:16px;border:1px dashed var(--bc-border);color:var(--bc-ink-faint);font-size:12px;';
		const hint = editorCard.createDiv({ text: t('set_select_space'), cls: 'bc-mono' });
		hint.style.cssText = 'padding:32px 16px;text-align:center;color:var(--bc-ink-faint);font-size:12px;';
		return;
	}

	const activeSpace = settings.spaces.find(s => s.id === editingSpaceId) ?? settings.spaces[0];
	onSelectSpace(activeSpace.id);

	// ── Sticky Left Space List ──────────────────────────────────────────────
	for (const sp of settings.spaces) {
		const count = spaceIndex.getBaseRecords(sp).length;
		const item = listCol.createDiv('bc-space-item');
		item.dataset.active = String(sp.id === activeSpace.id);

		const left = item.createDiv();
		left.style.minWidth = '0';
		const nameEl = left.createDiv({ text: sp.name });
		nameEl.style.cssText = 'font-size:13px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';

		const srcSummary = sp.source.mode === 'property'
			? `${sp.source.propertyKey ?? ''}=${sp.source.propertyValue ?? ''}`
			: (sp.source.value || '—');
		const metaEl = left.createDiv({ text: `${sp.source.mode}: ${srcSummary}`, cls: 'bc-mono' });
		metaEl.style.cssText = 'font-size:10.5px;color:var(--bc-ink-faint);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-top:2px;';

		item.createSpan({ text: formatLocaleNumber(count), cls: 'bc-space-item-cnt' });
		item.onclick = () => { onSelectSpace(sp.id); rerender(); };
	}

	// ── Right Tabbed Space Detail Card ──────────────────────────────────────
	renderSpaceDetailCard({
		editorCard,
		app,
		settings,
		activeSpace,
		spaceIndex,
		activeSubTab,
		onSelectSubTab,
		onSelectSpace,
		rerender,
		onSave,
	});
}

function renderSpaceDetailCard(params: {
	editorCard: HTMLElement;
	app: App;
	settings: BeaconSettings;
	activeSpace: SpaceConfig;
	spaceIndex: SpaceIndex;
	activeSubTab: SpaceSubTabId;
	onSelectSubTab: (tab: SpaceSubTabId) => void;
	onSelectSpace: (id: string | null) => void;
	rerender: () => void;
	onSave: (fullRefresh?: boolean) => Promise<void>;
}): void {
	const {
		editorCard, app, settings, activeSpace, spaceIndex,
		activeSubTab, onSelectSubTab, onSelectSpace, rerender, onSave,
	} = params;

	const schema = spaceIndex.getSchema(activeSpace);
	const baseRecords = spaceIndex.getBaseRecords(activeSpace);
	const matchedCount = baseRecords.length;
	const noteProps = schema.filter(p => p.kind === 'note');
	const dateProps = schema.filter(p => p.type === 'date');
	const studioRoot = (editorCard.closest('.beacon-root') as HTMLElement | null) ?? editorCard.ownerDocument.body;

	const mkSubLabel = (parent: HTMLElement, text: string) => {
		const el = parent.createDiv({ text });
		el.style.cssText = 'font-size:11.5px;color:var(--bc-ink-muted);margin-bottom:5px;';
		return el;
	};

	// ── Fixed Card Header (Name + Live Pill + Clone/Delete + Sub-Tabs) ──────
	const cardHead = editorCard.createDiv('bc-set-card-head bc-set-card-head-col');

	const topRow = cardHead.createDiv();
	topRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;';

	const titleWrap = topRow.createDiv();
	titleWrap.style.cssText = 'display:flex;align-items:center;gap:10px;flex:1;min-width:200px;flex-wrap:wrap;';

	const nameInput = titleWrap.createEl('input', {
		type: 'text',
		cls: 'bc-input',
		placeholder: t('set_space_name_ph'),
		value: activeSpace.name,
	});
	nameInput.style.cssText = 'width:210px;max-width:100%;font-size:14px;font-weight:600;';
	nameInput.addEventListener('change', async () => {
		activeSpace.name = nameInput.value.trim() || 'Space';
		await onSave(true);
		rerender();
	});

	const livePill = titleWrap.createSpan({
		text: t('set_live_count', { notes: matchedCount, props: noteProps.length }),
		cls: 'bc-set-pill',
	});

	const actionRow = topRow.createDiv();
	actionRow.style.cssText = 'display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;';

	const cloneBtn = actionRow.createEl('button', { type: 'button', cls: 'bc-btn bc-mono' });
	setButtonContent(cloneBtn, 'copy', t('set_clone_space'), 13);
	cloneBtn.onclick = async () => {
		const cloned = cloneSpaceConfig(activeSpace);
		const curIdx = settings.spaces.findIndex(s => s.id === activeSpace.id);
		if (curIdx >= 0) settings.spaces.splice(curIdx + 1, 0, cloned);
		else settings.spaces.push(cloned);
		onSelectSpace(cloned.id);
		spaceIndex.invalidate();
		await onSave(true);
		rerender();
	};

	const delHost = actionRow.createDiv();
	delHost.style.cssText = 'display:inline-flex;align-items:center;gap:6px;';

	const renderDeleteIdle = () => {
		delHost.empty();
		const delBtn = delHost.createEl('button', { type: 'button', cls: 'bc-btn bc-btn-danger bc-mono' });
		setButtonContent(delBtn, 'trash-2', t('set_delete_space'), 13);
		delBtn.onclick = () => renderDeleteConfirm();
	};

	const renderDeleteConfirm = () => {
		delHost.empty();
		const confirmBtn = delHost.createEl('button', {
			type: 'button',
			text: t('set_delete_confirm'),
			cls: 'bc-btn bc-btn-danger bc-mono',
		});
		confirmBtn.style.cssText = 'border-color:var(--bc-danger);background-color:var(--bc-danger);color:#fff;';
		confirmBtn.onclick = async () => {
			settings.spaces = settings.spaces.filter(s => s.id !== activeSpace.id);
			settings.overviewPins = settings.overviewPins.filter(p => p.spaceId !== activeSpace.id);
			if (settings.statsOverview?.dateSourceBySpace) {
				delete settings.statsOverview.dateSourceBySpace[activeSpace.id];
			}
			if (settings.activeSpaceId === activeSpace.id) {
				settings.activeSpaceId = settings.spaces[0]?.id ?? '';
			}
			onSelectSpace(settings.spaces[0]?.id ?? null);
			spaceIndex.invalidate();
			await onSave(true);
			rerender();
		};
		const cancelBtn = delHost.createEl('button', { type: 'button', text: t('cancel'), cls: 'bc-btn bc-mono' });
		cancelBtn.onclick = () => renderDeleteIdle();
	};
	renderDeleteIdle();

	// 3-Tab Sub-Navigation Bar
	const activeModCount = [
		activeSpace.features.calendarEnabled,
		activeSpace.features.diaryEnabled,
		Boolean(activeSpace.features.notesEnabled),
		activeSpace.features.tagsEnabled !== false,
	].filter(Boolean).length;

	const subTabsBar = cardHead.createDiv('bc-set-subtabs');
	const subDefs: { id: SpaceSubTabId; label: string; count?: string }[] = [
		{ id: 'general', label: t('set_subtab_general') },
		{ id: 'modules', label: t('set_subtab_modules'), count: `${activeModCount}/4` },
		{ id: 'formulas', label: t('set_subtab_formulas'), count: String(noteProps.length) },
	];
	for (const st of subDefs) {
		const btn = subTabsBar.createEl('button', { type: 'button', cls: 'bc-set-subtab' });
		btn.dataset.active = String(activeSubTab === st.id);
		btn.createSpan({ text: st.label });
		if (st.count) {
			const c = btn.createSpan({ text: st.count });
			c.style.cssText = 'font-size:10px;opacity:0.72;';
		}
		btn.onclick = () => {
			onSelectSubTab(st.id);
			rerender();
		};
	}

	// ── Card Body ───────────────────────────────────────────────────────────
	const cardBody = editorCard.createDiv('bc-set-card-body');

	if (activeSubTab === 'general') {
		renderSpaceGeneralSubTab({
			cardBody, app, activeSpace, spaceIndex, schema, baseRecords, noteProps, dateProps, livePill, mkSubLabel, rerender, onSave,
		});
	} else if (activeSubTab === 'modules') {
		renderSpaceModulesSubTab({
			cardBody, app, activeSpace, spaceIndex, noteProps, dateProps, mkSubLabel, rerender, onSave,
		});
	} else {
		renderSpaceFormulasSubTab({
			cardBody, studioRoot, activeSpace, spaceIndex, schema, baseRecords, noteProps, rerender, onSave,
		});
	}
}
