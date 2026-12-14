import type { App } from 'obsidian';
import type {
	FilterGroup,
	FilterOperator,
	PropertyDescriptor,
	SpaceConfig,
	SpaceSourceMode,
	VaultRecord,
} from '../../types';
import type { SpaceIndex } from '../../core/SpaceIndex';
import {
	attachEditorialSuggester,
	createEditorialDropdown,
	createEditorialSegmented,
} from '../../ui/primitives';
import { countFilterRules, renderFilterGroupEditor } from '../../ui/FilterGroupEditor';
import { t } from '../../i18n';
import { uid } from '../SettingsRenderer';
import { getVaultFolders, getVaultPropertyKeys, getVaultPropertyValues, getVaultTags } from '../VaultSuggester';

export interface SpaceGeneralSubTabContext {
	cardBody: HTMLElement;
	app: App;
	activeSpace: SpaceConfig;
	spaceIndex: SpaceIndex;
	schema: PropertyDescriptor[];
	baseRecords: VaultRecord[];
	noteProps: PropertyDescriptor[];
	dateProps: PropertyDescriptor[];
	livePill: HTMLElement;
	mkSubLabel: (parent: HTMLElement, text: string) => HTMLElement;
	rerender: () => void;
	onSave: (fullRefresh?: boolean) => Promise<void>;
}

/** Renders the General sub-tab (Note Source, Extra Source Filters, Core Roles & Rating, Period Inclusion Rule). */
export function renderSpaceGeneralSubTab(ctx: SpaceGeneralSubTabContext): void {
	const {
		cardBody, app, activeSpace, spaceIndex, schema, baseRecords,
		noteProps, dateProps, livePill, mkSubLabel, rerender, onSave,
	} = ctx;

	// 1. Note Source
	const srcBlock = cardBody.createDiv('bc-set-sec-block');
	const srcLbl = srcBlock.createDiv('bc-set-sec-lbl');
	srcLbl.createSpan({ text: t('set_source') });

	const srcControls = srcBlock.createDiv();
	srcControls.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;align-items:center;';

	createEditorialSegmented<SpaceSourceMode>({
		parent: srcControls,
		value: activeSpace.source.mode,
		options: [
			{ value: 'folder', label: t('set_source_folder') },
			{ value: 'tag', label: t('set_source_tag') },
			{ value: 'property', label: t('set_source_property') },
		],
		onChange: async (mode) => {
			activeSpace.source.mode = mode;
			spaceIndex.invalidate(activeSpace.id);
			await onSave(true);
			rerender();
		},
	});

	if (activeSpace.source.mode === 'property') {
		const pkInput = srcControls.createEl('input', {
			type: 'text',
			cls: 'bc-input bc-mono',
			placeholder: t('set_source_prop_key_ph'),
			value: activeSpace.source.propertyKey ?? '',
		});
		pkInput.style.cssText = 'flex:1;min-width:110px;';
		const commitKey = async (val: string) => {
			activeSpace.source.propertyKey = val.trim();
			spaceIndex.invalidate(activeSpace.id);
			await onSave(true);
			rerender();
		};
		pkInput.addEventListener('change', () => { void commitKey(pkInput.value); });
		attachEditorialSuggester({
			input: pkInput,
			cacheCandidates: true,
			getCandidates: () => getVaultPropertyKeys(app),
			onSelect: (v) => { pkInput.value = v; void commitKey(v); },
		});

		const pvInput = srcControls.createEl('input', {
			type: 'text',
			cls: 'bc-input bc-mono',
			placeholder: t('set_source_prop_val_ph'),
			value: activeSpace.source.propertyValue ?? '',
		});
		pvInput.style.cssText = 'flex:1;min-width:110px;';
		const commitVal = async (val: string) => {
			activeSpace.source.propertyValue = val.trim();
			spaceIndex.invalidate(activeSpace.id);
			await onSave(true);
			rerender();
		};
		pvInput.addEventListener('change', () => { void commitVal(pvInput.value); });
		attachEditorialSuggester({
			input: pvInput,
			cacheCandidates: true,
			getCandidates: () => getVaultPropertyValues(app, activeSpace.source.propertyKey ?? ''),
			onSelect: (v) => { pvInput.value = v; void commitVal(v); },
		});
	} else {
		const valInput = srcControls.createEl('input', {
			type: 'text',
			cls: 'bc-input bc-mono',
			placeholder: activeSpace.source.mode === 'folder' ? t('set_source_folder_ph') : t('set_source_tag_ph'),
			value: activeSpace.source.value,
		});
		valInput.style.cssText = 'flex:1;min-width:140px;';
		const commitSrc = async (val: string) => {
			activeSpace.source.value = val.trim();
			spaceIndex.invalidate(activeSpace.id);
			await onSave(true);
			rerender();
		};
		valInput.addEventListener('change', () => { void commitSrc(valInput.value); });
		attachEditorialSuggester({
			input: valInput,
			cacheCandidates: true,
			getCandidates: () => activeSpace.source.mode === 'folder' ? getVaultFolders(app) : getVaultTags(app),
			onSelect: (v) => { valInput.value = v; void commitSrc(v); },
		});
	}

	// Collapsible Extra Source Filters (collapsed when empty, open when active rules exist)
	const extraGroup: FilterGroup = activeSpace.source.extraFilters ?? { logic: 'and', rules: [] };
	const extraCount = countFilterRules(extraGroup);
	let extraOpen = extraCount > 0;

	const extraAcc = srcBlock.createDiv('bc-set-accordion');
	const extraBtn = extraAcc.createEl('button', { type: 'button', cls: 'bc-set-acc-head' });
	const extraLabelSpan = extraBtn.createSpan({ text: t('set_extra_filters_btn', { count: extraCount }) });
	const extraCaret = extraBtn.createSpan({ text: extraOpen ? '▾' : '▸' });

	const extraBody = extraAcc.createDiv('bc-set-acc-body');
	extraBody.style.display = extraOpen ? '' : 'none';

	renderFilterGroupEditor({
		host: extraBody,
		title: t('set_source_extra_filters'),
		group: extraGroup,
		schema,
		records: baseRecords,
		formulas: activeSpace.formulas ?? {},
		suggestionCache: new Map<string, string[]>(),
		onChanged: async () => {
			const nextCnt = countFilterRules(extraGroup);
			activeSpace.source.extraFilters = nextCnt > 0 ? extraGroup : undefined;
			extraLabelSpan.setText(t('set_extra_filters_btn', { count: nextCnt }));
			spaceIndex.invalidate(activeSpace.id);
			const nextMatched = spaceIndex.getBaseRecords(activeSpace).length;
			const nextProps = spaceIndex.getSchema(activeSpace).filter(p => p.kind === 'note').length;
			livePill.setText(t('set_live_count', { notes: nextMatched, props: nextProps }));
			await onSave(true);
		},
		onRedraw: rerender,
	});

	extraBtn.onclick = () => {
		extraOpen = !extraOpen;
		extraBody.style.display = extraOpen ? '' : 'none';
		extraCaret.setText(extraOpen ? '▾' : '▸');
	};

	cardBody.createDiv('bc-set-divider');

	// 2. Core Roles & Rating (unified across Dashboard, Library, Calendar, Inspector)
	const rolesBlock = cardBody.createDiv('bc-set-sec-block');
	const rolesLbl = rolesBlock.createDiv('bc-set-sec-lbl');
	rolesLbl.createSpan({ text: t('set_core_roles_rating') });
	rolesLbl.createSpan({ text: t('set_core_roles_hint') });

	const roleGrid = rolesBlock.createDiv('bc-field-grid-2');

	const dateRoleCol = roleGrid.createDiv();
	mkSubLabel(dateRoleCol, t('set_role_primary_date'));
	createEditorialDropdown({
		parent: dateRoleCol,
		fullWidth: true,
		mono: true,
		searchable: dateProps.length > 6,
		value: activeSpace.roles.primaryDate ?? '',
		options: [{ value: '', label: t('none') }, ...dateProps.map(p => ({ value: p.key, label: p.key, meta: p.kind }))],
		onChange: async (v) => { activeSpace.roles.primaryDate = v || undefined; await onSave(false); rerender(); },
	});

	const coverCol = roleGrid.createDiv();
	mkSubLabel(coverCol, t('set_role_cover'));
	createEditorialDropdown({
		parent: coverCol,
		fullWidth: true,
		mono: true,
		searchable: noteProps.length > 6,
		value: activeSpace.roles.coverImage ?? '',
		options: [
			{ value: '', label: t('none') },
			...noteProps.filter(p => p.type === 'text').map(p => ({ value: p.key, label: p.key, meta: `${Math.round(p.coverage * 100)}%` })),
		],
		onChange: async (v) => {
			activeSpace.roles.coverImage = v || undefined;
			const firstView = activeSpace.baseViews[0];
			if (firstView && !firstView.imageProperty) firstView.imageProperty = v;
			await onSave(false);
			rerender();
		},
	});

	// Rating Property + Scale Max moved into Core Roles (used across Inspector, History, Shelves, Dashboard)
	const numProps = noteProps.filter(p => p.type === 'number');

	const rFieldCol = roleGrid.createDiv();
	mkSubLabel(rFieldCol, t('set_diary_rating_field'));
	createEditorialDropdown({
		parent: rFieldCol,
		fullWidth: true,
		mono: true,
		searchable: numProps.length > 6,
		value: activeSpace.features.diaryRatingField ?? '',
		options: [{ value: '', label: t('none') }, ...numProps.map(p => ({ value: p.key, label: p.key }))],
		onChange: async (v) => {
			activeSpace.features.diaryRatingField = v || undefined;
			if (v && !activeSpace.features.diaryRatingScale) activeSpace.features.diaryRatingScale = 10;
			await onSave(false);
			rerender();
		},
	});

	const rScaleCol = roleGrid.createDiv();
	mkSubLabel(rScaleCol, t('set_diary_rating_scale'));
	const scaleInput = rScaleCol.createEl('input', {
		type: 'number',
		cls: 'bc-input bc-mono',
		placeholder: '10',
		value: String(activeSpace.features.diaryRatingScale ?? 10),
	});
	scaleInput.min = '1';
	scaleInput.max = '1000';
	scaleInput.style.width = '100%';
	scaleInput.addEventListener('change', async () => {
		const parsedScale = Number(scaleInput.value);
		activeSpace.features.diaryRatingScale = Number.isFinite(parsedScale) && parsedScale > 0 ? parsedScale : 10;
		await onSave(false);
	});

	// Period Inclusion Rule
	const pfBlock = rolesBlock.createDiv();
	mkSubLabel(pfBlock, t('set_role_period_filter'));
	const pfRow = pfBlock.createDiv('bc-filter-row');
	pfRow.style.flexWrap = 'wrap';
	const curRule = activeSpace.roles.periodFilter ?? { id: uid('pf'), property: '', operator: 'is' as FilterOperator, value: '' };

	createEditorialDropdown({
		parent: pfRow,
		minWidth: '140px',
		mono: true,
		searchable: noteProps.length > 6,
		value: curRule.property,
		options: [{ value: '', label: t('none') }, ...noteProps.map(p => ({ value: p.key, label: p.key, meta: p.type }))],
		onChange: async (prop) => {
			activeSpace.roles.periodFilter = prop ? { ...curRule, property: prop } : undefined;
			await onSave(false);
			rerender();
		},
	});

	const isSpan = pfRow.createSpan({ text: t('op_is'), cls: 'bc-mono' });
	isSpan.style.cssText = 'font-size:12px;color:var(--bc-accent);padding:0 4px;';

	const pfValInput = pfRow.createEl('input', {
		type: 'text',
		cls: 'bc-input bc-mono',
		placeholder: t('base_val_placeholder'),
		value: curRule.value,
	});
	pfValInput.style.cssText = 'flex:1;min-width:110px;';
	pfValInput.disabled = !curRule.property;
	if (!curRule.property) pfValInput.style.opacity = '0.5';
	pfValInput.addEventListener('change', async () => {
		if (curRule.property) {
			activeSpace.roles.periodFilter = { ...curRule, value: pfValInput.value.trim() };
			await onSave(false);
		}
	});
}
