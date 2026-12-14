import type { App, TFile } from 'obsidian';
import type { PropertyType } from '../types';
import { extractDate, formatDateUTC } from '../core/DateUtils';
import { resolveExistingWikilink } from '../core/WikilinkResolver';
import {
	attachEditorialSuggester,
	createEditorialToggle,
	createIcon,
	openEditorialDatePicker,
} from './primitives';
import { isExternalLinkValue } from './InspectorLinksBar';
import { t } from '../i18n';

/**
 * Renders an Obsidian-style typed property editor control inside `SideInspector`
 * (Boolean toggle, custom zero-Win32 Date picker, List tag pills + Smart Complete, Number, or Text).
 */
export function renderInspectorFieldEditor(params: {
	valCol: HTMLElement;
	propKey: string;
	propType: PropertyType;
	val: unknown;
	valuePool: Map<string, string[]>;
	writeProp: (key: string, nextVal: unknown, redraw?: boolean) => Promise<void>;
	isLinkPinned?: boolean;
	pinLimitReached?: boolean;
	onTogglePinLink?: () => void;
	app?: App;
	sourcePath?: string;
	onOpenWikilink?: (file: TFile) => void;
	resolveWikilinkSpaceName?: (file: TFile) => string | null;
}): void {
	const {
		valCol,
		propKey,
		propType,
		val,
		valuePool,
		writeProp,
		isLinkPinned = false,
		pinLimitReached = false,
		onTogglePinLink,
		app,
		sourcePath,
		onOpenWikilink,
		resolveWikilinkSpaceName,
	} = params;

	const getWikilinkTooltip = (file: TFile): string => {
		const spaceName = resolveWikilinkSpaceName?.(file);
		return spaceName
			? t('wikilink_open_in_space', { space: spaceName })
			: t('wikilink_open_note');
	};

	if (propType === 'boolean') {
		const isTrue = val === true || String(val).toLowerCase() === 'true';
		createEditorialToggle({
			parent: valCol,
			checked: isTrue,
			onChange: (next) => { void writeProp(propKey, next); },
		});
		return;
	}

	if (propType === 'date') {
		const parsed = extractDate(val);
		const isoVal = parsed ? formatDateUTC(parsed) : (typeof val === 'string' ? val : '');
		const inp = valCol.createEl('input', {
			type: 'text',
			cls: 'bc-input bc-mono',
			placeholder: 'YYYY-MM-DD',
			value: isoVal,
		});
		inp.style.cssText = 'flex:1;min-width:104px;height:26px;min-height:26px;';
		inp.addEventListener('change', () => {
			const raw = inp.value.trim();
			if (!raw) { void writeProp(propKey, ''); return; }
			const d = extractDate(raw);
			void writeProp(propKey, d ? formatDateUTC(d) : raw);
		});

		const openPicker = (e: MouseEvent) => {
			e.stopPropagation();
			openEditorialDatePicker({
				host: inp,
				value: inp.value,
				align: 'right',
				onSelect: (nextIso) => {
					inp.value = nextIso;
					void writeProp(propKey, nextIso);
				},
			});
		};
		inp.addEventListener('click', openPicker);

		const calBtn = valCol.createEl('button', {
			type: 'button',
			cls: 'bc-btn bc-btn-icon',
			attr: { title: t('insp_pick_date'), 'aria-label': t('insp_pick_date') },
		});
		createIcon(calBtn, 'calendar', 14);
		calBtn.style.cssText = 'height:26px;min-height:26px;width:26px;';
		calBtn.onclick = openPicker;

		if (isoVal) {
			const clrBtn = valCol.createEl('button', {
				type: 'button',
				cls: 'bc-btn bc-btn-ghost bc-btn-icon',
			});
			createIcon(clrBtn, 'x', 13);
			clrBtn.style.cssText = 'height:26px;min-height:26px;width:24px;';
			clrBtn.onclick = () => { void writeProp(propKey, ''); };
		}
		return;
	}

	if (propType === 'list') {
		const arr = Array.isArray(val)
			? val.map(v => String(v ?? '').trim()).filter(Boolean)
			: (val ? [String(val).trim()] : []);
		const pool = valuePool.get(propKey) ?? [];

		const listWrap = valCol.createDiv('bc-insp-list-wrap');
		for (const item of arr) {
			const chip = listWrap.createSpan('bc-insp-chip');
			const resolved = app && sourcePath && onOpenWikilink
				? resolveExistingWikilink(app, item, sourcePath)
				: null;
			if (resolved && onOpenWikilink) {
				const tip = getWikilinkTooltip(resolved.file);
				const linkBtn = chip.createEl('button', {
					type: 'button',
					cls: 'bc-wikilink-chip',
					attr: { title: tip, 'aria-label': `${tip}: ${resolved.display}` },
				});
				createIcon(linkBtn, 'link-2', 11, '', true);
				linkBtn.createSpan({ text: resolved.display });
				linkBtn.onclick = (e) => {
					e.stopPropagation();
					onOpenWikilink(resolved.file);
				};
			} else {
				chip.createSpan({ text: item });
			}
			const x = chip.createEl('button', { type: 'button', cls: 'bc-insp-chip-x' });
			createIcon(x, 'x', 11, '', true);
			x.onclick = (e) => {
				e.stopPropagation();
				const next = arr.filter(v => v !== item);
				void writeProp(propKey, next);
			};
		}

		const addIn = listWrap.createEl('input', {
			type: 'text',
			cls: 'bc-insp-inline-input',
			placeholder: t('insp_add_tag_ph'),
		});

		const addTag = (raw: string) => {
			const clean = raw.trim();
			if (!clean || arr.includes(clean)) return;
			void writeProp(propKey, [...arr, clean]);
		};

		attachEditorialSuggester({
			input: addIn,
			anchor: listWrap,
			getCandidates: () => pool.filter(v => !arr.includes(v)),
			onSelect: (picked) => addTag(picked),
		});

		addIn.addEventListener('keydown', (e) => {
			if (e.key === 'Enter') {
				e.preventDefault();
				addTag(addIn.value);
			} else if (e.key === 'Backspace' && !addIn.value && arr.length) {
				void writeProp(propKey, arr.slice(0, -1));
			}
		});
		return;
	}

	if (propType === 'number') {
		const inp = valCol.createEl('input', {
			type: 'number',
			cls: 'bc-input bc-mono',
			value: val !== null && val !== undefined ? String(val) : '',
			attr: { step: 'any' },
		});
		inp.style.cssText = 'width:120px;height:26px;min-height:26px;text-align:right;';
		inp.addEventListener('change', () => {
			const raw = inp.value.trim();
			if (raw === '') {
				void writeProp(propKey, '');
				return;
			}
			const n = Number(raw);
			if (!Number.isFinite(n)) {
				inp.value = val !== null && val !== undefined ? String(val) : '';
				return;
			}
			void writeProp(propKey, n);
		});
		return;
	}

	const strVal = val !== null && val !== undefined ? String(val) : '';
	const isUrl = isExternalLinkValue(strVal) !== null;
	const resolvedLink = app && sourcePath && onOpenWikilink
		? resolveExistingWikilink(app, strVal, sourcePath)
		: null;
	const pool = (valuePool.get(propKey) ?? []).filter(v => !/^https?:\/\//i.test(v) && !v.startsWith('[['));
	const inp = valCol.createEl('input', {
		type: 'text',
		cls: 'bc-input bc-mono',
		value: strVal,
	});
	inp.style.cssText = 'flex:1;min-width:0;height:26px;min-height:26px;';
	inp.addEventListener('change', () => {
		const nextVal = inp.value.trim();
		const nextResolved = app && sourcePath && onOpenWikilink
			? resolveExistingWikilink(app, nextVal, sourcePath)
			: null;
		const linkChanged = (resolvedLink?.file.path ?? null) !== (nextResolved?.file.path ?? null);
		void writeProp(propKey, nextVal, linkChanged);
	});

	if (resolvedLink && onOpenWikilink) {
		const tip = getWikilinkTooltip(resolvedLink.file);
		const jumpBtn = valCol.createEl('button', {
			type: 'button',
			cls: 'bc-wikilink-chip bc-wikilink-chip-jump',
			attr: { title: tip, 'aria-label': `${tip}: ${resolvedLink.display}` },
		});
		createIcon(jumpBtn, 'link-2', 12, '', true);
		jumpBtn.createSpan({ text: resolvedLink.display });
		jumpBtn.onclick = (e) => {
			e.stopPropagation();
			onOpenWikilink(resolvedLink.file);
		};
	}

	if (isUrl && onTogglePinLink) {
		const tip = isLinkPinned
			? t('insp_unpin_link')
			: pinLimitReached
			? t('insp_pin_limit')
			: t('insp_pin_link');
		const pinBtn = valCol.createEl('button', {
			type: 'button',
			cls: 'bc-btn bc-btn-ghost bc-btn-icon',
			attr: { title: tip, 'aria-label': tip },
		});
		pinBtn.style.cssText = 'height:26px;min-height:26px;width:26px;flex-shrink:0;';
		pinBtn.disabled = pinLimitReached;
		pinBtn.dataset.signal = String(isLinkPinned);
		createIcon(pinBtn, isLinkPinned ? 'pin-off' : 'pin', 13);
		pinBtn.onclick = (e) => {
			e.stopPropagation();
			if (!pinLimitReached) onTogglePinLink();
		};
	}

	if (pool.length > 0 && pool.length <= 60) {
		attachEditorialSuggester({
			input: inp,
			anchor: inp,
			getCandidates: () => pool,
			onSelect: (picked) => {
				inp.value = picked;
				void writeProp(propKey, picked);
			},
		});
	}
}
