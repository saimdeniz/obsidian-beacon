import type { BaseLayoutType, PropertyDescriptor, SavedBaseView, SpaceConfig } from '../../types';
import { cloneFilterGroup } from '../../core/QueryEngine';
import { uid } from '../../core/utils';
import {
	closePopoverForHost,
	createAnchoredPopover,
	createEditorialDropdown,
	createEditorialSegmented,
	createEditorialSlider,
	createIcon,
	setButtonContent,
} from '../../ui/primitives';
import { createDefaultBaseView } from '../../settings/SettingsRenderer';
import { t } from '../../i18n';

function cloneBaseView(src: SavedBaseView): SavedBaseView {
	return {
		...src,
		id: uid('view'),
		name: `${src.name} (${t('base_copy_suffix')})`,
		sorts: src.sorts.map(s => ({ ...s, id: uid('s') })),
		groupBy: src.groupBy ? { ...src.groupBy } : undefined,
		filters: cloneFilterGroup(src.filters, true),
		visibleProperties: [...src.visibleProperties],
		propertiesInitialized: src.propertiesInitialized ?? true,
		summaries: src.summaries ? { ...src.summaries } : {},
	};
}

/** Saved Views Switcher + Configure View Popover (Cards/Table, Card Size, Image Property, Fit, Aspect Ratio). */
export function renderViewSwitcherButton(params: {
	parent: HTMLElement;
	space: SpaceConfig;
	activeView: SavedBaseView;
	schema: PropertyDescriptor[];
	onSave: (fullRefresh?: boolean) => Promise<void>;
	onLiveCardStyle: (cardSize: number, aspectRatio: number, imageFit?: 'cover' | 'contain') => void;
	rerender: () => void;
}): void {
	const { parent, space, activeView, schema, onSave, onLiveCardStyle, rerender } = params;

	const wrap = parent.createDiv('bc-dropdown');
	const btn = wrap.createEl('button', { type: 'button', cls: 'bc-btn', attr: { title: activeView.name } });
	btn.style.cssText = 'color:var(--bc-ink);min-width:112px;max-width:240px;justify-content:space-between;';

	const leftPart = btn.createSpan('bc-view-pick-inner');
	createIcon(leftPart, activeView.layout === 'cards' ? 'layout-grid' : 'table', 15);
	leftPart.createSpan({ text: activeView.name, cls: 'bc-view-pick-label' });
	const chev = createIcon(btn, 'chevron-down', 13);
	chev.style.cssText = 'opacity:0.6;flex-shrink:0;';

	btn.onclick = (e) => {
		e.stopPropagation();
		if (closePopoverForHost(wrap, 'records-view')) return;
		const pop = createAnchoredPopover({ host: wrap, key: 'records-view', width: '268px' });
		pop.el.addClass('bc-views-popover');

		const showList = () => {
			pop.el.style.width = '268px';
			pop.el.empty();
			const list = pop.el.createDiv('bc-dropdown-list bc-scroll');
			for (const sv of space.baseViews) {
				const row = list.createDiv('bc-view-row');

				const pick = row.createEl('button', {
					type: 'button',
					cls: 'bc-dropdown-item bc-view-pick',
					attr: { title: sv.name },
				});
				pick.dataset.active = String(sv.id === activeView.id);
				const pickLeft = pick.createSpan('bc-view-pick-inner');
				createIcon(pickLeft, sv.layout === 'cards' ? 'layout-grid' : 'table', 14);
				pickLeft.createSpan({ text: sv.name, cls: 'bc-view-pick-label', attr: { title: sv.name } });
				pick.onclick = async () => {
					space.activeBaseViewId = sv.id;
					pop.close();
					await onSave(false);
					rerender();
				};

				const cfgBtn = row.createEl('button', {
					type: 'button',
					cls: 'bc-btn bc-btn-ghost',
					attr: { title: t('base_configure_view') },
				});
				createIcon(cfgBtn, 'chevron-right', 13);
				cfgBtn.style.cssText = 'width:26px;height:26px;min-height:26px;padding:0;flex-shrink:0;';
				cfgBtn.onclick = (ev) => {
					ev.stopPropagation();
					space.activeBaseViewId = sv.id;
					showConfigure(sv);
				};
			}

			const foot = pop.el.createDiv('bc-pop-divider');
			foot.style.cssText = 'margin-top:6px;padding-top:6px;';
			const addBtn = foot.createEl('button', { type: 'button', text: t('base_add_view'), cls: 'bc-dropdown-item bc-mono' });
			addBtn.style.color = 'var(--bc-accent)';
			addBtn.onclick = async () => {
				const nv = createDefaultBaseView(`${t('rec_view_default')} ${space.baseViews.length + 1}`, space.roles.coverImage ?? '');
				space.baseViews.push(nv);
				space.activeBaseViewId = nv.id;
				await onSave(false);
				rerender();
				showConfigure(nv);
			};
		};

		const showConfigure = (v: SavedBaseView) => {
			pop.el.style.width = '268px';
			pop.el.empty();
			const sec = pop.el.createDiv('bc-pop-section');

			const head = sec.createDiv();
			head.style.cssText = 'display:flex;justify-content:space-between;padding-bottom:8px;border-bottom:1px solid var(--bc-border);';
			const backBtn = head.createEl('button', { type: 'button', cls: 'bc-btn bc-btn-ghost bc-mono' });
			setButtonContent(backBtn, 'chevron-left', t('base_configure_view'), 13);
			backBtn.style.cssText = 'height:24px;min-height:24px;padding:0 4px;';
			backBtn.onclick = () => showList();

			const headActions = head.createDiv();
			headActions.style.cssText = 'display:inline-flex;align-items:center;gap:4px;';

			const dupHeadBtn = headActions.createEl('button', {
				type: 'button',
				cls: 'bc-btn bc-btn-ghost',
				attr: { title: t('base_duplicate_view') },
			});
			createIcon(dupHeadBtn, 'copy', 12);
			dupHeadBtn.style.cssText = 'width:24px;height:24px;min-height:24px;padding:0;';
			dupHeadBtn.onclick = async () => {
				const copy = cloneBaseView(v);
				space.baseViews.push(copy);
				space.activeBaseViewId = copy.id;
				await onSave(false);
				rerender();
				showConfigure(copy);
			};

			if (space.baseViews.length > 1) {
				const delBtn = headActions.createEl('button', {
					type: 'button',
					cls: 'bc-btn bc-btn-ghost bc-btn-danger',
					attr: { title: t('base_delete_view') },
				});
				createIcon(delBtn, 'trash-2', 13);
				delBtn.style.cssText = 'width:24px;height:24px;min-height:24px;padding:0;';
				delBtn.onclick = async () => {
					const idx = space.baseViews.findIndex(x => x.id === v.id);
					if (idx > -1) space.baseViews.splice(idx, 1);
					space.activeBaseViewId = space.baseViews[0]?.id;
					pop.close();
					await onSave(false);
					rerender();
				};
			}

			const nameIn = sec.createEl('input', { type: 'text', cls: 'bc-input', value: v.name });
			nameIn.style.width = '100%';
			nameIn.addEventListener('change', async () => {
				v.name = nameIn.value.trim() || t('rec_view_default');
				await onSave(false);
				rerender();
			});

			const lLbl = sec.createDiv({ text: t('base_layout') });
			lLbl.style.cssText = 'font-size:12px;color:var(--bc-ink-muted);';
			createEditorialSegmented<BaseLayoutType>({
				parent: sec,
				fullWidth: true,
				value: v.layout,
				options: [
					{ value: 'cards', label: t('base_layout_cards'), icon: 'layout-grid' },
					{ value: 'table', label: t('base_layout_table'), icon: 'table' },
				],
				onChange: async (layout) => {
					v.layout = layout;
					await onSave(false);
					rerender();
					showConfigure(v);
				},
			});

			const imgLbl = sec.createDiv({ text: t('base_image_prop') });
			imgLbl.style.cssText = 'font-size:12px;color:var(--bc-ink-muted);';
			const textProps = schema.filter(p => p.kind === 'note' && p.type === 'text');
			createEditorialDropdown({
				parent: sec,
				fullWidth: true,
				mono: true,
				value: v.imageProperty,
				options: [{ value: '', label: t('none') }, ...textProps.map(p => ({ value: p.key, label: p.key }))],
				onChange: async (val) => { v.imageProperty = val; await onSave(false); rerender(); showConfigure(v); },
			});

			// Inline Display controls directly inside the single Configure View popover (no nested second popup!)
			const dispDivider = sec.createDiv('bc-pop-divider');
			dispDivider.style.cssText = 'margin:4px 0 2px;padding-top:8px;';

			createEditorialSlider({
				parent: dispDivider,
				label: t('base_card_size'),
				min: 130,
				max: 300,
				step: 5,
				value: v.cardSize,
				formatValue: (val) => `${val}px`,
				onInput: (val) => {
					v.cardSize = val;
					onLiveCardStyle(v.cardSize, v.aspectRatio, v.imageFit);
				},
				onChange: async (val) => {
					v.cardSize = val;
					onLiveCardStyle(v.cardSize, v.aspectRatio, v.imageFit);
					await onSave(false);
				},
			});

			const fitLbl = sec.createDiv({ text: t('base_image_fit') });
			fitLbl.style.cssText = 'font-size:11px;color:var(--bc-ink-faint);text-transform:uppercase;letter-spacing:0.05em;';
			createEditorialSegmented<'cover' | 'contain'>({
				parent: sec,
				fullWidth: true,
				value: v.imageFit ?? 'cover',
				options: [
					{ value: 'cover', label: t('base_fit_cover') },
					{ value: 'contain', label: t('base_fit_contain') },
				],
				onChange: async (fit) => {
					v.imageFit = fit;
					onLiveCardStyle(v.cardSize, v.aspectRatio, v.imageFit);
					await onSave(false);
				},
			});

			createEditorialSlider({
				parent: sec,
				label: t('base_aspect_ratio'),
				min: 0.55,
				max: 2.0,
				step: 0.05,
				value: v.aspectRatio,
				formatValue: (val) => val.toFixed(2),
				onInput: (val) => {
					v.aspectRatio = val;
					onLiveCardStyle(v.cardSize, v.aspectRatio, v.imageFit);
				},
				onChange: async (val) => {
					v.aspectRatio = val;
					onLiveCardStyle(v.cardSize, v.aspectRatio, v.imageFit);
					await onSave(false);
				},
			});
		};

		showList();
	};
}
