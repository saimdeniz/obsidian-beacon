import type {
	PropertyDescriptor,
	SavedBaseView,
	SpaceConfig,
	VaultRecord,
} from '../../types';
import {
	attachListDragReorder,
	closePopoverForHost,
	createAnchoredPopover,
	createEditorialCheckbox,
	createEditorialDropdown,
	createIcon,
	setButtonContent,
} from '../../ui/primitives';
import { countFilterRules, renderFilterGroupEditor } from '../../ui/FilterGroupEditor';
import { openFormulaModal } from '../../ui/FormulaModal';
import { uid } from '../../settings/SettingsRenderer';
import { t } from '../../i18n';

/** Multi-level Sort Popover Button. */
export function renderSortPopoverButton(
	parent: HTMLElement,
	view: SavedBaseView,
	schema: PropertyDescriptor[],
	onChanged: () => Promise<void>,
): void {
	const wrap = parent.createDiv('bc-dropdown');
	const btn = wrap.createEl('button', { type: 'button', cls: 'bc-btn bc-btn-ghost' });
	btn.dataset.signal = String(view.sorts.length > 0);
	setButtonContent(btn, 'arrow-up-down', t('base_sort'), 15);
	if (view.sorts.length) btn.createSpan({ text: String(view.sorts.length), cls: 'bc-mono' });

	btn.onclick = (e) => {
		e.stopPropagation();
		if (closePopoverForHost(wrap, 'records-sort')) return;
		const pop = createAnchoredPopover({ host: wrap, key: 'records-sort', align: 'right', width: '320px' });

		const draw = () => {
			pop.el.empty();
			const sec = pop.el.createDiv('bc-pop-section');
			const h = sec.createDiv({ text: t('base_sort_by'), cls: 'bc-mono' });
			h.style.cssText = 'font-size:11px;text-transform:uppercase;color:var(--bc-ink-faint);';

			view.sorts.forEach((s, idx) => {
				const row = sec.createDiv('bc-filter-row');
				createEditorialDropdown({
					parent: row,
					minWidth: '140px',
					mono: true,
					searchable: schema.length > 6,
					value: s.property,
					options: schema.map(p => ({ value: p.key, label: p.key, meta: p.type })),
					onChange: async (prop) => { s.property = prop; await onChanged(); draw(); },
				});

				const dirBtn = row.createEl('button', {
					type: 'button',
					text: s.direction === 'desc' ? t('base_dir_desc') : t('base_dir_asc'),
					cls: 'bc-btn bc-mono',
				});
				dirBtn.style.color = 'var(--bc-accent)';
				dirBtn.onclick = async () => {
					s.direction = s.direction === 'desc' ? 'asc' : 'desc';
					await onChanged();
					draw();
				};

				const del = row.createEl('button', { type: 'button', cls: 'bc-btn bc-btn-ghost bc-btn-danger bc-btn-icon' });
				createIcon(del, 'x', 13);
				del.onclick = async () => { view.sorts.splice(idx, 1); await onChanged(); draw(); };
			});

			const addBtn = sec.createEl('button', { type: 'button', text: t('base_add_sort'), cls: 'bc-btn bc-mono' });
			addBtn.style.borderStyle = 'dashed';
			addBtn.onclick = async () => {
				view.sorts.push({ id: uid('s'), property: schema[0]?.key ?? 'file.name', direction: 'desc' });
				await onChanged();
				draw();
			};
		};
		draw();
	};
}

/** Group-By Popover Button. */
export function renderGroupPopoverButton(
	parent: HTMLElement,
	view: SavedBaseView,
	schema: PropertyDescriptor[],
	onChanged: () => Promise<void>,
	pausedByDrill = false,
): void {
	const wrap = parent.createDiv('bc-dropdown');
	const hasSavedGroup = Boolean(view.groupBy?.property);
	const isActive = hasSavedGroup && !pausedByDrill;
	const btn = wrap.createEl('button', { type: 'button', cls: 'bc-btn bc-btn-ghost' });
	btn.dataset.signal = String(isActive);
	setButtonContent(btn, 'layout-list', t('base_group'), 15);
	if (isActive) btn.createSpan({ text: `· ${view.groupBy!.property}`, cls: 'bc-mono' });

	btn.onclick = (e) => {
		e.stopPropagation();
		if (closePopoverForHost(wrap, 'records-group')) return;
		const pop = createAnchoredPopover({ host: wrap, key: 'records-group', align: 'right', width: '270px' });
		let q = '';

		const draw = () => {
			pop.el.empty();
			const sec = pop.el.createDiv('bc-pop-section');
			const head = sec.createDiv();
			head.style.cssText = 'display:flex;justify-content:space-between;align-items:center;';
			const h = head.createSpan({ text: t('base_group_by'), cls: 'bc-mono' });
			h.style.cssText = 'font-size:11px;text-transform:uppercase;color:var(--bc-ink-faint);';

			if (view.groupBy?.property) {
				const tools = head.createDiv();
				tools.style.cssText = 'display:flex;gap:4px;';
				const dirBtn = tools.createEl('button', { type: 'button', cls: 'bc-span-chip' });
				createIcon(dirBtn, view.groupBy.direction === 'desc' ? 'arrow-down' : 'arrow-up', 13);
				dirBtn.dataset.active = 'true';
				dirBtn.onclick = async () => {
					view.groupBy!.direction = view.groupBy!.direction === 'desc' ? 'asc' : 'desc';
					await onChanged();
					draw();
				};
				const clrBtn = tools.createEl('button', { type: 'button', cls: 'bc-span-chip bc-btn-danger' });
				createIcon(clrBtn, 'x', 13);
				clrBtn.onclick = async () => { view.groupBy = undefined; await onChanged(); pop.close(); };
			}

			const searchIn = sec.createEl('input', { type: 'text', cls: 'bc-input', placeholder: t('base_find_prop'), value: q });
			searchIn.style.width = '100%';
			const list = sec.createDiv('bc-dropdown-list bc-scroll');
			const drawList = () => {
				list.empty();
				const shown = q ? schema.filter(p => p.key.toLowerCase().includes(q)) : schema;
				for (const p of shown) {
					const it = list.createEl('button', { type: 'button', cls: 'bc-dropdown-item bc-mono', attr: { title: p.key } });
					it.dataset.active = String(!pausedByDrill && view.groupBy?.property === p.key);
					const kSpan = it.createSpan({ text: p.key });
					kSpan.style.cssText = 'min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
					const kindSpan = it.createSpan({ text: p.kind });
					kindSpan.style.cssText = 'opacity:0.5;font-size:11px;flex-shrink:0;';
					it.onclick = async () => {
						view.groupBy = { property: p.key, direction: view.groupBy?.direction ?? 'desc' };
						await onChanged();
						pop.close();
					};
				}
			};
			searchIn.oninput = () => { q = searchIn.value.trim().toLowerCase(); drawList(); };
			drawList();
		};
		draw();
	};
}

/** All-Views & This-View Filter Builder Popover Button (Typed Boolean/Date + Live Space Autocomplete). */
export function renderFilterPopoverButton(
	parent: HTMLElement,
	space: SpaceConfig,
	view: SavedBaseView,
	schema: PropertyDescriptor[],
	records: VaultRecord[],
	onChanged: () => Promise<void>,
): void {
	const wrap = parent.createDiv('bc-dropdown');
	const count = countFilterRules(space.globalFilters) + countFilterRules(view.filters);
	const btn = wrap.createEl('button', { type: 'button', cls: 'bc-btn bc-btn-ghost' });
	btn.dataset.signal = String(count > 0);
	setButtonContent(btn, 'list-filter', t('base_filter'), 15);
	if (count > 0) btn.createSpan({ text: String(count), cls: 'bc-mono' });

	btn.onclick = (e) => {
		e.stopPropagation();
		if (closePopoverForHost(wrap, 'records-filter')) return;
		const pop = createAnchoredPopover({ host: wrap, key: 'records-filter', align: 'right', width: '460px' });
		const suggestionCache = new Map<string, string[]>();

		const draw = () => {
			pop.el.empty();
			renderFilterGroupEditor({
				host: pop.el,
				title: `${t('base_all_views')} (${countFilterRules(space.globalFilters)})`,
				group: space.globalFilters,
				schema,
				records,
				formulas: space.formulas,
				suggestionCache,
				onChanged,
				onRedraw: draw,
			});
			const div = pop.el.createDiv('bc-pop-divider');
			renderFilterGroupEditor({
				host: div,
				title: `${t('base_this_view')} (${countFilterRules(view.filters)})`,
				group: view.filters,
				schema,
				records,
				formulas: space.formulas,
				suggestionCache,
				onChanged,
				onRedraw: draw,
			});
		};
		draw();
	};
}

/** 3-Tier Properties Picker + Add Formula + Hide All Popover Button. */
export function renderPropertiesPopoverButton(params: {
	parent: HTMLElement;
	studioRoot: HTMLElement;
	space: SpaceConfig;
	view: SavedBaseView;
	schema: PropertyDescriptor[];
	sampleRecord: VaultRecord | undefined;
	onChanged: () => Promise<void>;
}): void {
	const { parent, studioRoot, space, view, schema, sampleRecord, onChanged } = params;
	const wrap = parent.createDiv('bc-dropdown');
	const btn = wrap.createEl('button', { type: 'button', cls: 'bc-btn bc-btn-ghost' });
	setButtonContent(btn, 'list', t('base_properties'), 15);

	btn.onclick = (e) => {
		e.stopPropagation();
		if (closePopoverForHost(wrap, 'records-props')) return;
		const pop = createAnchoredPopover({ host: wrap, key: 'records-props', align: 'right', width: '296px' });
		let q = '';
		let draggedKey: string | null = null;

		const sec = pop.el.createDiv('bc-pop-section');
		const searchIn = sec.createEl('input', { type: 'text', cls: 'bc-input', placeholder: t('base_find_prop') });
		searchIn.style.width = '100%';
		const list = sec.createDiv('bc-dropdown-list bc-scroll');

		const drawList = () => {
			list.empty();
			const activeSchema = schema.filter(p => p.kind !== 'formula' || p.key.slice('formula.'.length) in space.formulas);
			const byKey = new Map(activeSchema.map(p => [p.key, p]));
			const visibleSet = new Set<string>();
			const visibleProps: PropertyDescriptor[] = [];

			for (const key of view.visibleProperties) {
				const desc = byKey.get(key);
				if (desc && !visibleSet.has(key)) {
					visibleSet.add(key);
					if (!q || desc.key.toLowerCase().includes(q)) {
						visibleProps.push(desc);
					}
				}
			}

			const hiddenProps = activeSchema.filter(
				p => !visibleSet.has(p.key) && (!q || p.key.toLowerCase().includes(q)),
			);

			if (visibleProps.length > 1) {
				list.createDiv({ text: t('rec_reorder_cols_hint'), cls: 'bc-prop-hint bc-mono' });
			}

			const renderPropRow = (p: PropertyDescriptor, on: boolean) => {
				const isFormula = p.kind === 'formula';
				const rowHost = list.createDiv('bc-prop-row');
				rowHost.dataset.active = String(on);

				if (on) {
					const grip = createIcon(rowHost, 'grip-vertical', 13, 'bc-drag-grip');
					grip.title = t('rec_reorder_cols_hint');
					attachListDragReorder({
						el: rowHost,
						container: list,
						id: p.key,
						getDraggedId: () => draggedKey,
						setDraggedId: (next) => { draggedKey = next; },
						onReorder: async (fromKey, toKey) => {
							const fromIdx = view.visibleProperties.indexOf(fromKey);
							const toIdx = view.visibleProperties.indexOf(toKey);
							if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return;
							const [moved] = view.visibleProperties.splice(fromIdx, 1);
							view.visibleProperties.splice(toIdx, 0, moved);
							view.propertiesInitialized = true;
							drawList();
							await onChanged();
						},
					});
				}

				const item = rowHost.createEl('button', { type: 'button', cls: 'bc-dropdown-item bc-mono' });
				const l = item.createSpan();
				l.style.cssText = 'display:inline-flex;align-items:center;gap:8px;min-width:0;overflow:hidden;';
				createEditorialCheckbox({ parent: l, checked: on });
				const k = l.createSpan({ text: p.key, attr: { title: p.key } });
				k.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
				if (isFormula) k.style.color = 'var(--bc-accent)';

				const kind = item.createSpan({ text: isFormula ? 'ƒx' : p.kind === 'file' ? 'file' : p.type });
				kind.style.cssText = 'opacity:0.5;font-size:11px;flex-shrink:0;';

				item.onclick = async () => {
					view.propertiesInitialized = true;
					view.visibleProperties = on
						? view.visibleProperties.filter(x => x !== p.key)
						: [...view.visibleProperties, p.key];
					drawList();
					await onChanged();
				};

				if (isFormula) {
					const fName = p.key.slice('formula.'.length);
					const editBtn = rowHost.createEl('button', {
						type: 'button',
						cls: 'bc-btn bc-btn-ghost',
						attr: { title: t('fm_edit_btn'), 'aria-label': t('fm_edit_btn') },
					});
					createIcon(editBtn, 'pencil', 12);
					editBtn.style.cssText = 'width:24px;height:24px;min-height:24px;padding:0;flex-shrink:0;';
					editBtn.onclick = (ev) => {
						ev.stopPropagation();
						pop.close();
						openFormulaModal({
							studioRoot,
							space,
							schema,
							sampleRecord,
							initialName: fName,
							initialExpr: space.formulas[fName] ?? p.formulaExpr ?? '',
							onSave: async (nextName, nextExpr) => {
								const oldKey = `formula.${fName}`;
								const nextKey = `formula.${nextName}`;
								if (nextName !== fName) {
									delete space.formulas[fName];
									for (const bv of space.baseViews) {
										if (bv.visibleProperties.includes(oldKey)) {
											bv.visibleProperties = Array.from(
												new Set(bv.visibleProperties.map(x => (x === oldKey ? nextKey : x))),
											);
										}
										if (bv.summaries && oldKey in bv.summaries) {
											bv.summaries[nextKey] = bv.summaries[oldKey];
											delete bv.summaries[oldKey];
										}
									}
								}
								space.formulas[nextName] = nextExpr;
								if (!view.visibleProperties.includes(nextKey)) view.visibleProperties.push(nextKey);
								await onChanged();
							},
						});
					};

					const delBtn = rowHost.createEl('button', {
						type: 'button',
						cls: 'bc-btn bc-btn-ghost bc-btn-danger',
						attr: { title: t('fm_delete_btn'), 'aria-label': t('fm_delete_btn') },
					});
					createIcon(delBtn, 'x', 12);
					delBtn.style.cssText = 'width:24px;height:24px;min-height:24px;padding:0;flex-shrink:0;';
					delBtn.onclick = async (ev) => {
						ev.stopPropagation();
						delete space.formulas[fName];
						for (const bv of space.baseViews) {
							bv.visibleProperties = bv.visibleProperties.filter(x => x !== p.key);
							if (bv.summaries && p.key in bv.summaries) {
								delete bv.summaries[p.key];
							}
						}
						drawList();
						await onChanged();
					};
				}
			};

			for (const p of visibleProps) renderPropRow(p, true);
			if (visibleProps.length > 0 && hiddenProps.length > 0) {
				list.createDiv('bc-prop-divider');
			}
			for (const p of hiddenProps) renderPropRow(p, false);
		};
		searchIn.oninput = () => { q = searchIn.value.trim().toLowerCase(); drawList(); };
		drawList();

		const foot = sec.createDiv('bc-pop-divider');
		foot.style.paddingTop = '6px';
		const addF = foot.createEl('button', { type: 'button', cls: 'bc-dropdown-item bc-mono' });
		const addFLeft = addF.createSpan();
		addFLeft.style.cssText = 'display:inline-flex;align-items:center;gap:8px;';
		createIcon(addFLeft, 'sigma', 13);
		addFLeft.createSpan({ text: t('base_add_formula') });
		addF.style.color = 'var(--bc-accent)';
		addF.onclick = () => {
			pop.close();
			openFormulaModal({
				studioRoot,
				space,
				schema,
				sampleRecord,
				onSave: async (name, expr) => {
					space.formulas[name] = expr;
					const fKey = `formula.${name}`;
					if (!view.visibleProperties.includes(fKey)) view.visibleProperties.push(fKey);
					await onChanged();
				},
			});
		};

		const hideAll = foot.createEl('button', { type: 'button', cls: 'bc-dropdown-item bc-mono' });
		const hideAllLeft = hideAll.createSpan();
		hideAllLeft.style.cssText = 'display:inline-flex;align-items:center;gap:8px;';
		createIcon(hideAllLeft, 'eye-off', 13);
		hideAllLeft.createSpan({ text: t('base_hide_all') });
		hideAll.style.color = 'var(--bc-ink-muted)';
		hideAll.onclick = async () => {
			view.propertiesInitialized = true;
			view.visibleProperties = [];
			await onChanged();
			drawList();
		};
	};
}
