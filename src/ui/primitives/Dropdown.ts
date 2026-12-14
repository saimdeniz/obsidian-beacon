import { createAnchoredPopover } from './Popover';
import { createIcon, setLucideIcon } from './Icon';
import { t } from '../../i18n';

export interface DropdownOption<T extends string = string> {
	value: T;
	label: string;
	meta?: string;
	icon?: string;
	mono?: boolean;
}

export function createEditorialDropdown<T extends string = string>(params: {
	parent: HTMLElement;
	options: DropdownOption<T>[];
	value: T;
	placeholder?: string;
	searchable?: boolean;
	align?: 'left' | 'right';
	fullWidth?: boolean;
	minWidth?: string;
	mono?: boolean;
	onChange: (value: T) => void;
}): { wrap: HTMLElement; button: HTMLButtonElement } {
	const {
		parent,
		options,
		value,
		placeholder = '—',
		searchable = false,
		align = 'left',
		fullWidth = false,
		minWidth,
		mono = false,
		onChange,
	} = params;

	const doc = parent.ownerDocument;
	const win = doc.defaultView ?? window;

	const wrap = parent.createDiv({
		cls: `bc-dropdown ${fullWidth ? 'bc-dropdown-full' : ''}`,
	});

	let currentVal: T = value;
	const selected = options.find(o => o.value === currentVal);
	const button = wrap.createEl('button', {
		type: 'button',
		cls: `bc-btn ${mono ? 'bc-mono' : ''}`,
	});
	button.setAttribute('aria-haspopup', 'listbox');
	button.setAttribute('aria-expanded', 'false');
	button.style.justifyContent = 'space-between';
	button.style.color = 'var(--bc-ink)';
	if (fullWidth) button.style.width = '100%';
	if (minWidth) button.style.minWidth = minWidth;

	const triggerInner = button.createSpan();
	triggerInner.style.cssText = 'display:inline-flex;align-items:center;gap:6px;min-width:0;overflow:hidden;';
	let triggerIco: HTMLElement | null = null;
	const syncTriggerIcon = (iconName?: string) => {
		if (iconName) {
			if (!triggerIco) {
				triggerIco = createIcon(triggerInner, iconName, 13, 'bc-dd-opt-ico');
				triggerIco.style.opacity = '0.68';
				triggerIco.style.flexShrink = '0';
				triggerInner.insertBefore(triggerIco, triggerInner.firstChild);
			} else {
				setLucideIcon(triggerIco, iconName, 13);
				triggerIco.style.display = '';
			}
		} else if (triggerIco) {
			triggerIco.style.display = 'none';
		}
	};
	syncTriggerIcon(selected?.icon);

	const labelSpan = triggerInner.createSpan({
		text: selected?.label ?? (currentVal || placeholder),
	});
	labelSpan.style.overflow = 'hidden';
	labelSpan.style.textOverflow = 'ellipsis';
	labelSpan.style.whiteSpace = 'nowrap';
	const chev = createIcon(button, 'chevron-down', 13);
	chev.style.opacity = '0.6';
	chev.style.flexShrink = '0';

	let openPop: { el: HTMLElement; close: () => void } | null = null;

	button.addEventListener('click', (e) => {
		e.stopPropagation();
		if (openPop) {
			openPop.close();
			openPop = null;
			return;
		}
		button.dataset.open = 'true';
		button.setAttribute('aria-expanded', 'true');

		let query = '';
		let filteredOptions: DropdownOption<T>[] = [];
		let itemEls: HTMLButtonElement[] = [];
		let highlightedIndex = -1;

		const selectOption = (opt: DropdownOption<T>, restoreFocus = false) => {
			currentVal = opt.value;
			labelSpan.setText(opt.label);
			syncTriggerIcon(opt.icon);
			openPop?.close();
			if (restoreFocus) button.focus();
			onChange(opt.value);
		};

		const syncHighlight = (scrollIntoView: boolean, focusItem: boolean) => {
			for (let i = 0; i < itemEls.length; i++) {
				const item = itemEls[i];
				const opt = filteredOptions[i];
				const isHl = i === highlightedIndex;
				item.dataset.highlighted = String(isHl);
				item.style.backgroundColor = isHl && opt?.value !== currentVal ? 'var(--bc-surface-subtle)' : '';
			}
			if (highlightedIndex >= 0 && highlightedIndex < itemEls.length) {
				const activeEl = itemEls[highlightedIndex];
				if (scrollIntoView && typeof activeEl.scrollIntoView === 'function') {
					activeEl.scrollIntoView({ block: 'nearest' });
				}
				if (focusItem) {
					activeEl.focus({ preventScroll: true });
				}
			}
		};

		const onKeydown = (ev: KeyboardEvent) => {
			if (!openPop || !openPop.el.isConnected) return;
			const target = ev.target as Node | null;
			const activeEl = doc.activeElement;
			const inDropdown = Boolean(
				(target && (wrap.contains(target) || openPop.el.contains(target)))
				|| (activeEl && (wrap.contains(activeEl) || openPop.el.contains(activeEl))),
			);
			if (!inDropdown) return;

			if (ev.key === 'ArrowDown') {
				ev.preventDefault();
				ev.stopPropagation();
				if (!filteredOptions.length) return;
				highlightedIndex = highlightedIndex < 0 ? 0 : (highlightedIndex + 1) % filteredOptions.length;
				syncHighlight(true, !searchable);
			} else if (ev.key === 'ArrowUp') {
				ev.preventDefault();
				ev.stopPropagation();
				if (!filteredOptions.length) return;
				highlightedIndex = highlightedIndex <= 0 ? filteredOptions.length - 1 : highlightedIndex - 1;
				syncHighlight(true, !searchable);
			} else if (ev.key === 'Enter') {
				if (highlightedIndex >= 0 && highlightedIndex < filteredOptions.length) {
					ev.preventDefault();
					ev.stopPropagation();
					selectOption(filteredOptions[highlightedIndex], true);
				}
			}
		};

		openPop = createAnchoredPopover({
			host: wrap,
			align,
			width: fullWidth ? '100%' : undefined,
			onClose: () => {
				doc.removeEventListener('keydown', onKeydown, true);
				button.dataset.open = 'false';
				button.setAttribute('aria-expanded', 'false');
				openPop = null;
			},
		});

		doc.addEventListener('keydown', onKeydown, true);

		if (searchable) {
			const searchInput = openPop.el.createEl('input', {
				type: 'text',
				cls: 'bc-input',
				placeholder: t('base_search'),
			});
			searchInput.style.width = '100%';
			searchInput.style.marginBottom = '6px';
			searchInput.addEventListener('input', () => {
				query = searchInput.value.trim().toLowerCase();
				renderItems();
			});
			win.requestAnimationFrame(() => searchInput.focus());
		}

		const listEl = openPop.el.createDiv('bc-dropdown-list bc-scroll');
		listEl.setAttribute('role', 'listbox');

		const renderItems = () => {
			listEl.empty();
			filteredOptions = query
				? options.filter(o =>
					o.label.toLowerCase().includes(query) ||
					o.value.toLowerCase().includes(query) ||
					(o.meta ?? '').toLowerCase().includes(query),
				)
				: options;
			itemEls = [];

			if (!filteredOptions.length) {
				highlightedIndex = -1;
				const empty = listEl.createDiv({ text: '—', cls: 'bc-mono' });
				empty.style.padding = '8px 10px';
				empty.style.color = 'var(--bc-ink-faint)';
				empty.style.fontSize = '12px';
				return;
			}

			filteredOptions.forEach((opt, idx) => {
				const item = listEl.createEl('button', {
					type: 'button',
					cls: `bc-dropdown-item ${opt.mono || mono ? 'bc-mono' : ''}`,
				});
				const isSelected = opt.value === currentVal;
				item.setAttribute('role', 'option');
				item.setAttribute('aria-selected', String(isSelected));
				item.dataset.active = String(isSelected);
				const leftWrap = item.createSpan();
				leftWrap.style.cssText = 'display:inline-flex;align-items:center;gap:7px;min-width:0;overflow:hidden;';
				if (opt.icon) {
					const ico = createIcon(leftWrap, opt.icon, 13, 'bc-dd-opt-ico');
					ico.style.opacity = '0.65';
					ico.style.flexShrink = '0';
				}
				const lbl = leftWrap.createSpan({ text: opt.label });
				lbl.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
				if (opt.meta) {
					const metaEl = item.createSpan({ text: opt.meta, cls: 'bc-mono' });
					metaEl.style.opacity = '0.55';
					metaEl.style.fontSize = '11px';
					metaEl.style.flexShrink = '0';
				}
				item.addEventListener('mouseenter', () => {
					highlightedIndex = idx;
					syncHighlight(false, false);
				});
				item.addEventListener('click', (ev) => {
					ev.stopPropagation();
					selectOption(opt, false);
				});
				itemEls.push(item);
			});

			const selectedIdx = query ? 0 : filteredOptions.findIndex(o => o.value === currentVal);
			highlightedIndex = selectedIdx >= 0 ? selectedIdx : 0;
			syncHighlight(false, false);
		};

		renderItems();
	});

	return { wrap, button };
}
