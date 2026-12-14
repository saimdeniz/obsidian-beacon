import type { BaseLayoutType, PropertyDescriptor, SavedBaseView, SpaceConfig } from '../../types';
import { cloneFilterGroup } from '../../core/QueryEngine';
import { uid } from '../../core/utils';
import {
	closePopoverForHost,
	createAnchoredPopover,
	createEditorialDropdown,
	createEditorialSegmented,
	createIcon,
	setButtonContent,
} from '../../ui/primitives';
import { openPosterDisplayPopover } from '../../ui/primitives/PosterDisplayPopover';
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
			closePopoverForHost(pop.el, 'records-card-display');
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
				showConfigure(nv);
			};
		};

		const showConfigure = (v: SavedBaseView) => {
			closePopoverForHost(pop.el, 'records-card-display');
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
					space.baseViews = space.baseViews.filter(x => x.id !== v.id);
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

			const displayBtn = sec.createEl('button', { type: 'button', cls: 'bc-btn' });
			displayBtn.style.cssText = 'width:100%;justify-content:space-between;';
			const dispLeft = displayBtn.createSpan();
			dispLeft.style.cssText = 'display:inline-flex;align-items:center;gap:6px;';
			createIcon(dispLeft, 'sliders-horizontal', 13);
			dispLeft.createSpan({ text: t('hist_display_btn') });
			const dispRight = displayBtn.createSpan();
			dispRight.style.cssText = 'display:inline-flex;align-items:center;gap:4px;color:var(--bc-ink-muted);font-size:11px;';
			const dispSummary = dispRight.createSpan({ cls: 'bc-mono' });
			createIcon(dispRight, 'chevron-right', 13);
			const updateDisplaySummary = () => {
				dispSummary.setText(`${v.cardSize}px · ${v.aspectRatio.toFixed(2)}`);
			};
			updateDisplaySummary();

			displayBtn.onclick = (ev) => {
				ev.stopPropagation();
				openPosterDisplayPopover({
					host: displayBtn,
					key: 'records-card-display',
					align: 'left',
					width: '260px',
					value: {
						cardSize: v.cardSize,
						imageFit: v.imageFit,
						aspectRatio: v.aspectRatio,
					},
					cardSize: {
						label: t('base_card_size'),
						min: 130,
						max: 300,
						step: 5,
						unit: 'px',
					},
					imageFit: {
						label: t('base_image_fit'),
						coverLabel: t('base_fit_cover'),
						containLabel: t('base_fit_contain'),
					},
					aspectRatio: {
						label: t('base_aspect_ratio'),
						min: 0.55,
						max: 2.0,
						step: 0.05,
					},
					onInput: (next) => {
						v.cardSize = next.cardSize;
						v.imageFit = next.imageFit;
						v.aspectRatio = next.aspectRatio;
						updateDisplaySummary();
						onLiveCardStyle(v.cardSize, v.aspectRatio, v.imageFit);
					},
					onChange: async (next) => {
						v.cardSize = next.cardSize;
						v.imageFit = next.imageFit;
						v.aspectRatio = next.aspectRatio;
						updateDisplaySummary();
						onLiveCardStyle(v.cardSize, v.aspectRatio, v.imageFit);
						await onSave(false);
					},
				});
			};
		};

		showList();
	};
}
