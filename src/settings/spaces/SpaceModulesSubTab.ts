import type { App } from 'obsidian';
import type { NotesSourceMode, PropertyDescriptor, SpaceConfig } from '../../types';
import type { SpaceIndex } from '../../core/SpaceIndex';
import {
	attachEditorialSuggester,
	closePopoverForHost,
	createEditorialDropdown,
	createEditorialSegmented,
	createEditorialToggle,
	openPropertyPickerPopover,
} from '../../ui/primitives';
import { t } from '../../i18n';
import { getCommonHeadings } from '../VaultSuggester';

export interface SpaceModulesSubTabContext {
	cardBody: HTMLElement;
	app: App;
	activeSpace: SpaceConfig;
	spaceIndex: SpaceIndex;
	noteProps: PropertyDescriptor[];
	dateProps: PropertyDescriptor[];
	mkSubLabel: (parent: HTMLElement, text: string) => HTMLElement;
	rerender: () => void;
	onSave: (fullRefresh?: boolean) => Promise<void>;
}

/** Renders the Modules sub-tab (Calendar, History, Notes, and Shelves toggles & pickers). */
export function renderSpaceModulesSubTab(ctx: SpaceModulesSubTabContext): void {
	const { cardBody, app, activeSpace, spaceIndex, noteProps, dateProps, mkSubLabel, rerender, onSave } = ctx;

	const mkModCard = (
		title: string,
		desc: string,
		enabled: boolean,
		onToggle: (on: boolean) => Promise<void>,
	): HTMLElement | null => {
		const card = cardBody.createDiv('bc-mod-card');
		card.dataset.enabled = String(enabled);
		const head = card.createDiv('bc-mod-head');
		const left = head.createDiv('bc-set-card-title-group');
		left.createDiv({ text: title, cls: 'bc-set-card-title' });
		left.createDiv({ text: desc, cls: 'bc-set-card-desc' });
		createEditorialToggle({
			parent: head,
			checked: enabled,
			onChange: onToggle,
		});
		return enabled ? card.createDiv('bc-mod-body') : null;
	};

	// 1. Calendar Module
	mkModCard(
		t('nav_calendar'),
		t('set_cal_mod_desc'),
		activeSpace.features.calendarEnabled,
		async (on) => { activeSpace.features.calendarEnabled = on; await onSave(true); rerender(); },
	);

	// 2. History Module (uses History labels + searchable PropertyPickerPopover for Ledger Columns)
	const histBody = mkModCard(
		t('set_history_view'),
		t('set_history_desc'),
		activeSpace.features.diaryEnabled,
		async (on) => { activeSpace.features.diaryEnabled = on; await onSave(true); rerender(); },
	);

	if (histBody) {
		const diaryDatesGrid = histBody.createDiv('bc-field-grid-2');
		const diaryDateCandidates = [
			...dateProps,
			...noteProps.filter(p => p.type === 'text' && /date|start|end|finish|complete/i.test(p.key)),
		];
		const uniqueDateOpts = Array.from(new Map(diaryDateCandidates.map(p => [p.key, p])).values());

		const dStartCol = diaryDatesGrid.createDiv();
		mkSubLabel(dStartCol, t('set_history_start'));
		createEditorialDropdown({
			parent: dStartCol,
			fullWidth: true,
			mono: true,
			searchable: uniqueDateOpts.length > 6,
			value: activeSpace.features.diaryStartDate ?? '',
			options: [{ value: '', label: t('none') }, ...uniqueDateOpts.map(p => ({ value: p.key, label: p.key, meta: p.type }))],
			onChange: async (v) => { activeSpace.features.diaryStartDate = v || undefined; await onSave(false); rerender(); },
		});

		const dEndCol = diaryDatesGrid.createDiv();
		mkSubLabel(dEndCol, t('set_history_end'));
		createEditorialDropdown({
			parent: dEndCol,
			fullWidth: true,
			mono: true,
			searchable: uniqueDateOpts.length > 6,
			value: activeSpace.features.diaryEndDate ?? '',
			options: [{ value: '', label: t('none') }, ...uniqueDateOpts.map(p => ({ value: p.key, label: p.key, meta: p.type }))],
			onChange: async (v) => { activeSpace.features.diaryEndDate = v || undefined; await onSave(false); rerender(); },
		});

		const histRow2 = histBody.createDiv('bc-field-grid-2');
		histRow2.style.alignItems = 'end';

		// Searchable Ledger Columns Picker (up to 3) via shared openPropertyPickerPopover
		const metaCol = histRow2.createDiv();
		mkSubLabel(metaCol, t('set_diary_columns'));
		const candidateMeta = noteProps.filter(p =>
			p.key !== activeSpace.features.diaryStartDate &&
			p.key !== activeSpace.features.diaryEndDate &&
			p.key !== activeSpace.roles.coverImage &&
			p.key !== 'title',
		);

		const pickerBtn = metaCol.createEl('button', { type: 'button', cls: 'bc-btn bc-mono' });
		pickerBtn.style.cssText = 'width:100%;justify-content:space-between;height:32px;min-height:32px;';
		const updatePickerLabel = () => {
			const sel = activeSpace.features.diaryDisplayFields ?? [];
			pickerBtn.empty();
			const txt = pickerBtn.createSpan({
				text: sel.length ? sel.join(', ') : t('set_history_cols_pick'),
			});
			txt.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:' + (sel.length ? 'var(--bc-ink)' : 'var(--bc-ink-faint)');
			const badge = pickerBtn.createSpan({ text: `${sel.length}/3 ▾`, cls: 'bc-set-pill' });
			badge.style.cssText = 'padding:1px 6px;font-size:10px;flex-shrink:0;';
		};
		updatePickerLabel();

		pickerBtn.onclick = (e) => {
			e.stopPropagation();
			const popKey = `history-cols-${activeSpace.id}`;
			if (closePopoverForHost(pickerBtn, popKey)) return;
			openPropertyPickerPopover({
				host: pickerBtn,
				key: popKey,
				title: t('set_diary_columns'),
				align: 'left',
				width: '272px',
				maxSelected: 3,
				items: () => candidateMeta.map(p => ({ key: p.key, label: p.key, type: p.type })),
				getSelected: () => activeSpace.features.diaryDisplayFields ?? [],
				onToggle: async (key, checked) => {
					const cur = [...(activeSpace.features.diaryDisplayFields ?? [])];
					if (checked) {
						if (!cur.includes(key)) {
							if (cur.length >= 3) cur.shift();
							cur.push(key);
						}
					} else {
						const idx = cur.indexOf(key);
						if (idx >= 0) cur.splice(idx, 1);
					}
					activeSpace.features.diaryDisplayFields = cur;
					updatePickerLabel();
					await onSave(false);
				},
				onReset: async () => {
					activeSpace.features.diaryDisplayFields = [];
					updatePickerLabel();
					await onSave(false);
				},
				isResetDisabled: () => !(activeSpace.features.diaryDisplayFields?.length),
			});
		};

		// Show "In Progress" section toggle
		const inProgBox = histRow2.createDiv('bc-set-row-box');
		inProgBox.style.height = '32px';
		inProgBox.style.padding = '0 10px';
		const ipLbl = inProgBox.createSpan({ text: t('set_diary_show_in_progress') });
		ipLbl.style.cssText = 'font-size:12px;color:var(--bc-ink-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
		createEditorialToggle({
			parent: inProgBox,
			checked: activeSpace.features.diaryShowInProgress ?? true,
			onChange: async (on) => { activeSpace.features.diaryShowInProgress = on; await onSave(false); },
		});
	}

	// 3. Notes Module
	const notesBody = mkModCard(
		t('set_enable_notes'),
		t('set_enable_notes_desc'),
		Boolean(activeSpace.features.notesEnabled),
		async (on) => {
			activeSpace.features.notesEnabled = on;
			if (on && !activeSpace.features.notesSourceMode) {
				activeSpace.features.notesSourceMode = 'heading';
				activeSpace.features.notesHeading = activeSpace.features.notesHeading || 'Notes';
			}
			await onSave(true);
			rerender();
		},
	);

	if (notesBody) {
		const mode = activeSpace.features.notesSourceMode ?? 'heading';
		const modeCol = notesBody.createDiv();
		mkSubLabel(modeCol, t('set_notes_source'));
		createEditorialSegmented<NotesSourceMode>({
			parent: modeCol,
			fullWidth: true,
			value: mode,
			options: [
				{ value: 'heading',  label: t('set_notes_src_heading') },
				{ value: 'property', label: t('set_notes_src_property') },
				{ value: 'body',     label: t('set_notes_src_body') },
			],
			onChange: async (m) => {
				activeSpace.features.notesSourceMode = m;
				await onSave(false);
				rerender();
			},
		});

		if (mode === 'heading') {
			const hCol = notesBody.createDiv();
			mkSubLabel(hCol, t('set_notes_heading_name'));
			const hInput = hCol.createEl('input', {
				type: 'text',
				cls: 'bc-input bc-mono',
				placeholder: t('set_notes_heading_ph'),
				value: activeSpace.features.notesHeading ?? 'Notes',
			});
			hInput.style.width = '100%';
			const commitHeading = async (val: string) => {
				activeSpace.features.notesHeading = val.trim() || 'Notes';
				await onSave(false);
			};
			hInput.addEventListener('change', () => { void commitHeading(hInput.value); });
			attachEditorialSuggester({
				input: hInput,
				cacheCandidates: true,
				getCandidates: () => getCommonHeadings(app, spaceIndex.getBaseRecords(activeSpace).map(r => r.filePath)),
				onSelect: (v) => { hInput.value = v; void commitHeading(v); },
			});
		} else if (mode === 'property') {
			const pCol = notesBody.createDiv();
			mkSubLabel(pCol, t('set_notes_prop_name'));
			const textProps = noteProps.filter(p => p.type === 'text' || p.type === 'list');
			createEditorialDropdown({
				parent: pCol,
				fullWidth: true,
				mono: true,
				searchable: textProps.length > 6,
				value: activeSpace.features.notesProperty ?? '',
				options: [{ value: '', label: t('none') }, ...textProps.map(p => ({ value: p.key, label: p.key }))],
				onChange: async (v) => { activeSpace.features.notesProperty = v || undefined; await onSave(false); },
			});
		}
	}

	// 4. Shelves Module
	mkModCard(
		t('set_enable_tags'),
		t('set_enable_tags_desc'),
		activeSpace.features.tagsEnabled !== false,
		async (on) => { activeSpace.features.tagsEnabled = on; await onSave(true); rerender(); },
	);
}
