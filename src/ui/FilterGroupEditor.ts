import type {
	FilterGroup,
	FilterOperator,
	PropertyDescriptor,
	VaultRecord,
} from '../types';
import { FormulaEngine } from '../core/FormulaEngine';
import { isValueEmpty } from '../core/QueryEngine';
import { uid } from '../settings/SettingsRenderer';
import {
	attachEditorialSuggester,
	createEditorialDropdown,
	createEditorialSegmented,
	createIcon,
	getPropertyTypeIcon,
	openEditorialDatePicker,
} from './primitives';
import { t, type I18nKey } from '../i18n';

const FILTER_OPERATORS: readonly FilterOperator[] = [
	'is', 'is_not', 'contains', 'not_contains', 'gt', 'gte', 'lt', 'lte', 'empty', 'not_empty',
];
const BOOLEAN_OPERATORS: readonly FilterOperator[] = ['is', 'is_not', 'empty', 'not_empty'];
const RELATIVE_DATE_CHIPS: readonly { token: string; key: I18nKey; isRange: boolean }[] = [
	{ token: 'today',        key: 'rel_today',      isRange: false },
	{ token: 'last_7_days',  key: 'rel_last_7',     isRange: true },
	{ token: 'last_30_days', key: 'rel_last_30',    isRange: true },
	{ token: 'this_month',   key: 'rel_this_month', isRange: true },
	{ token: 'this_year',    key: 'rel_this_year',  isRange: true },
	{ token: 'next_30_days', key: 'rel_next_30',    isRange: true },
];

/** Counts total active filter rules across a group and its nested sub-groups. */
export function countFilterRules(group?: FilterGroup): number {
	if (!group) return 0;
	let total = group.rules.length;
	if (group.groups) {
		for (const sub of group.groups) total += countFilterRules(sub);
	}
	return total;
}

function collectPropertySuggestions(
	records: VaultRecord[],
	property: string,
	formulas: Record<string, string>,
): string[] {
	const counts = new Map<string, number>();
	for (const rec of records) {
		const raw = FormulaEngine.getRecordValue(rec, property, formulas);
		if (isValueEmpty(raw)) continue;
		const items = Array.isArray(raw) ? raw : [raw];
		for (const it of items) {
			const s = String(it ?? '').trim();
			if (s) counts.set(s, (counts.get(s) ?? 0) + 1);
		}
	}
	return [...counts.entries()]
		.sort((a, b) => b[1] - a[1])
		.slice(0, 120)
		.map(([k]) => k);
}

/**
 * Shared Editorial Filter Group Editor (used by both Records Filter and Dashboard Tab Filter).
 * Supports typed Boolean True/False segmented control, Date Picker, live Space Autocomplete,
 * and nested AND/OR sub-groups (Obsidian Bases parity).
 */
export function renderFilterGroupEditor(params: {
	host: HTMLElement;
	title: string;
	group: FilterGroup;
	schema: PropertyDescriptor[];
	records: VaultRecord[];
	formulas: Record<string, string>;
	suggestionCache: Map<string, string[]>;
	depth?: number;
	onRemoveSelf?: () => Promise<void>;
	onChanged: () => Promise<void>;
	onRedraw: () => void;
}): void {
	const {
		host,
		title,
		group,
		schema,
		records,
		formulas,
		suggestionCache,
		depth = 0,
		onRemoveSelf,
		onChanged,
		onRedraw,
	} = params;
	const schemaMap = new Map(schema.map(p => [p.key, p]));

	const getSuggestions = (prop: string): string[] => {
		let list = suggestionCache.get(prop);
		if (!list) {
			list = collectPropertySuggestions(records, prop, formulas);
			suggestionCache.set(prop, list);
		}
		return list;
	};

	const sec = host.createDiv(depth === 0 ? 'bc-pop-section' : 'bc-filter-subgroup');
	const head = sec.createDiv();
	head.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:8px;';
	head.createSpan({ text: title, cls: 'bc-mono' }).style.cssText = depth === 0
		? 'font-size:12px;'
		: 'font-size:11px;color:var(--bc-ink-faint);text-transform:uppercase;';

	const headRight = head.createDiv();
	headRight.style.cssText = 'display:inline-flex;align-items:center;gap:6px;';

	const logicBtn = headRight.createEl('button', {
		type: 'button',
		text: group.logic === 'and' ? t('base_match_all') : t('base_match_any'),
		cls: 'bc-span-chip',
	});
	logicBtn.dataset.active = 'true';
	logicBtn.onclick = async (e) => {
		e.stopPropagation();
		group.logic = group.logic === 'and' ? 'or' : 'and';
		await onChanged();
		onRedraw();
	};

	if (onRemoveSelf) {
		const rmGrp = headRight.createEl('button', {
			type: 'button',
			cls: 'bc-span-chip bc-btn-danger',
			attr: { title: t('remove_widget') },
		});
		createIcon(rmGrp, 'x', 13);
		rmGrp.onclick = async (e) => {
			e.stopPropagation();
			await onRemoveSelf();
		};
	}

	const hasAny = group.rules.length > 0 || (group.groups?.length ?? 0) > 0;
	if (!hasAny) {
		sec.createDiv({ text: t('base_no_filters'), cls: 'bc-mono' }).style.cssText = 'font-size:11px;color:var(--bc-ink-faint);';
	}

	group.rules.forEach((rule, idx) => {
		const row = sec.createDiv('bc-filter-row');
		const prefix = row.createSpan({
			text: idx === 0 ? t('base_where') : (group.logic === 'and' ? t('base_and') : t('base_or')),
			cls: 'bc-mono',
		});
		prefix.style.cssText = 'font-size:11px;color:var(--bc-ink-faint);width:36px;flex-shrink:0;';

		const propDesc = schemaMap.get(rule.property);
		const isBool = propDesc?.type === 'boolean';
		const isDate = propDesc?.type === 'date';
		const ops = isBool ? BOOLEAN_OPERATORS : FILTER_OPERATORS;
		if (isBool && !ops.includes(rule.operator)) {
			rule.operator = 'is';
		}

		createEditorialDropdown({
			parent: row,
			minWidth: '104px',
			mono: true,
			searchable: schema.length > 6,
			value: rule.property,
			options: schema.map(p => ({ value: p.key, label: p.key, icon: getPropertyTypeIcon(p) })),
			onChange: async (prop) => {
				rule.property = prop;
				const nextDesc = schemaMap.get(prop);
				if (nextDesc?.type === 'boolean') {
					if (!BOOLEAN_OPERATORS.includes(rule.operator)) rule.operator = 'is';
					if (rule.value !== 'true' && rule.value !== 'false') rule.value = 'true';
				}
				await onChanged();
				onRedraw();
			},
		});

		createEditorialDropdown({
			parent: row,
			minWidth: '80px',
			mono: true,
			value: rule.operator,
			options: ops.map(op => ({ value: op, label: t(`op_${op}` as I18nKey) })),
			onChange: async (op) => {
				rule.operator = op as FilterOperator;
				await onChanged();
				onRedraw();
			},
		});

		if (rule.operator !== 'empty' && rule.operator !== 'not_empty') {
			if (isBool) {
				const curBool = rule.value.toLowerCase() === 'false' ? 'false' : 'true';
				if (rule.value !== curBool) rule.value = curBool;
				const segHost = row.createDiv();
				segHost.style.cssText = 'flex:1;min-width:92px;';
				createEditorialSegmented<'true' | 'false'>({
					parent: segHost,
					fullWidth: true,
					value: curBool,
					options: [
						{ value: 'true',  label: t('filter_true') },
						{ value: 'false', label: t('filter_false') },
					],
					onChange: async (val) => { rule.value = val; await onChanged(); },
				});
			} else if (isDate) {
				const dateWrap = row.createDiv();
				dateWrap.style.cssText = 'flex:1;min-width:0;display:flex;align-items:center;gap:4px;';
				const valIn = dateWrap.createEl('input', {
					type: 'text',
					cls: 'bc-input bc-mono',
					placeholder: 'YYYY-MM-DD',
					value: rule.value,
				});
				valIn.style.cssText = 'flex:1;min-width:0;';
				valIn.addEventListener('change', async () => { rule.value = valIn.value.trim(); await onChanged(); });
				const calBtn = dateWrap.createEl('button', { type: 'button', cls: 'bc-btn bc-btn-icon' });
				createIcon(calBtn, 'calendar', 14);
				calBtn.onclick = (ev) => {
					ev.stopPropagation();
					openEditorialDatePicker({
						host: calBtn,
						value: rule.value,
						onSelect: async (iso) => {
							rule.value = iso;
							valIn.value = iso;
							await onChanged();
						},
					});
				};
			} else {
				const valIn = row.createEl('input', {
					type: 'text',
					cls: 'bc-input bc-mono',
					placeholder: t('base_val_placeholder'),
					value: rule.value,
				});
				valIn.style.cssText = 'flex:1;min-width:0;';
				valIn.addEventListener('change', async () => { rule.value = valIn.value; await onChanged(); });
				attachEditorialSuggester({
					input: valIn,
					getCandidates: () => getSuggestions(rule.property),
					onSelect: async (picked) => {
						valIn.value = picked;
						rule.value = picked;
						await onChanged();
					},
				});
			}
		}

		const del = row.createEl('button', { type: 'button', cls: 'bc-btn bc-btn-ghost bc-btn-danger bc-btn-icon' });
		createIcon(del, 'x', 13);
		del.onclick = async (e) => {
			e.stopPropagation();
			group.rules.splice(idx, 1);
			await onChanged();
			onRedraw();
		};

		if (isDate && rule.operator !== 'empty' && rule.operator !== 'not_empty') {
			const chipRow = sec.createDiv('bc-rel-date-chips');
			chipRow.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px;padding-left:42px;margin-top:-2px;';
			const curToken = rule.value.trim().toLowerCase().replace(/^\$/, '');
			for (const chip of RELATIVE_DATE_CHIPS) {
				const btn = chipRow.createEl('button', {
					type: 'button',
					text: t(chip.key),
					cls: 'bc-span-chip bc-mono',
				});
				btn.style.cssText = 'height:20px;min-height:20px;padding:0 6px;font-size:10px;';
				btn.dataset.active = String(curToken === chip.token);
				btn.onclick = async (ev) => {
					ev.stopPropagation();
					rule.value = chip.token;
					if (chip.isRange && rule.operator !== 'is' && rule.operator !== 'is_not') {
						rule.operator = 'is';
					}
					await onChanged();
					onRedraw();
				};
			}
		}
	});

	// Nested Filter Sub-Groups (supports AND-of-ORs / OR-of-ANDs cleanly)
	if (group.groups?.length) {
		group.groups.forEach((sub, gIdx) => {
			const subLabel = group.rules.length === 0 && gIdx === 0
				? t('base_filter_group')
				: `${group.logic === 'and' ? t('base_and') : t('base_or')} · ${t('base_filter_group')}`;
			renderFilterGroupEditor({
				host: sec,
				title: subLabel,
				group: sub,
				schema,
				records,
				formulas,
				suggestionCache,
				depth: depth + 1,
				onRemoveSelf: async () => {
					group.groups?.splice(gIdx, 1);
					if (!group.groups?.length) group.groups = undefined;
					await onChanged();
					onRedraw();
				},
				onChanged,
				onRedraw,
			});
		});
	}

	const actions = sec.createDiv();
	actions.style.cssText = 'display:flex;align-items:center;gap:6px;flex-wrap:wrap;';

	const add = actions.createEl('button', { type: 'button', text: t('base_add_filter'), cls: 'bc-btn bc-mono' });
	add.style.cssText = 'border-style:dashed;width:fit-content;';
	add.onclick = async (e) => {
		e.stopPropagation();
		const firstProp = schema[0];
		const initVal = firstProp?.type === 'boolean' ? 'true' : '';
		group.rules.push({
			id: uid('f'),
			property: firstProp?.key ?? 'file.name',
			operator: 'is',
			value: initVal,
		});
		await onChanged();
		onRedraw();
	};

	if (depth < 1) {
		const addGrp = actions.createEl('button', { type: 'button', text: t('base_add_filter_group'), cls: 'bc-btn bc-mono' });
		addGrp.style.cssText = 'border-style:dashed;width:fit-content;color:var(--bc-ink-muted);';
		addGrp.onclick = async (e) => {
			e.stopPropagation();
			if (!group.groups) group.groups = [];
			const firstProp = schema[0];
			const initVal = firstProp?.type === 'boolean' ? 'true' : '';
			group.groups.push({
				logic: group.logic === 'and' ? 'or' : 'and',
				rules: [{
					id: uid('f'),
					property: firstProp?.key ?? 'file.name',
					operator: 'is',
					value: initVal,
				}],
			});
			await onChanged();
			onRedraw();
		};
	}
}
