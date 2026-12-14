import type { PinnedLinkConfig, SpaceConfig, VaultRecord } from '../types';
import { closePopoverForHost, createAnchoredPopover, createIcon } from './primitives';
import { t } from '../i18n';

export const MAX_PINNED_LINKS = 6;

/** Normalizes legacy `string[]` or new `PinnedLinkConfig[]` entries seamlessly. */
export function normalizePinnedLinks(raw?: (string | PinnedLinkConfig)[]): PinnedLinkConfig[] {
	if (!Array.isArray(raw)) return [];
	const seen = new Set<string>();
	const out: PinnedLinkConfig[] = [];
	for (const item of raw) {
		const prop = typeof item === 'string' ? item.trim() : item?.property?.trim();
		if (!prop || seen.has(prop)) continue;
		seen.add(prop);
		const lbl = typeof item === 'string' ? undefined : item.label?.trim() || undefined;
		out.push({ property: prop, label: lbl });
		if (out.length >= MAX_PINNED_LINKS) break;
	}
	return out;
}

const SAFE_STEAM_PREFIXES = [
	'steam://openurl/',
	'steam://store/',
	'steam://url/',
	'steam://nav/',
] as const;

export function isExternalLinkValue(val: unknown): string | null {
	if (typeof val !== 'string') return null;
	const clean = val.trim();
	if (!clean) return null;
	let parsed: URL;
	try {
		parsed = new URL(clean);
	} catch {
		return null;
	}
	const protocol = parsed.protocol.toLowerCase();
	if (protocol === 'http:' || protocol === 'https:') {
		return parsed.href;
	}
	if (protocol === 'steam:') {
		const lower = clean.toLowerCase();
		if (SAFE_STEAM_PREFIXES.some(prefix => lower.startsWith(prefix) && lower.length > prefix.length)) {
			return clean;
		}
		return null;
	}
	return null;
}

/**
 * Fixed-alignment full-width Pinned Quick-Link Strip directly below `.bc-inspector-hero`.
 * - Consistent vertical rhythm regardless of title length or cover presence
 * - Enforces MAX_PINNED_LINKS (6) with safe truncation
 * - Click opens link; right-click or quiet `✎` configures custom button labels (`steamUrl → Steam`)
 */
export function renderInspectorLinksBar(params: {
	parent: HTMLElement;
	space: SpaceConfig;
	record: VaultRecord;
	onChanged: () => void;
}): void {
	const { parent, space, record, onChanged } = params;
	const normalized = normalizePinnedLinks(space.pinnedLinkProperties);
	if (!normalized.length) return;

	const active: { cfg: PinnedLinkConfig; url: string }[] = [];
	for (const cfg of normalized) {
		const url = isExternalLinkValue(record.fields[cfg.property]);
		if (url) active.push({ cfg, url });
	}
	if (!active.length) return;

	const strip = parent.createDiv('bc-inspector-links-strip');
	const btnGroup = strip.createDiv('bc-inspector-links-group');

	for (const { cfg, url } of active) {
		const btn = btnGroup.createEl('button', {
			type: 'button',
			cls: 'bc-btn bc-mono bc-insp-link-btn',
			attr: { title: `${cfg.label || cfg.property} · ${url}` },
		});
		createIcon(btn, 'external-link', 13);
		const span = btn.createSpan({ text: cfg.label || cfg.property });
		span.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
		btn.onclick = () => {
			const safeUrl = isExternalLinkValue(url);
			if (safeUrl) window.open(safeUrl, '_blank', 'noopener,noreferrer');
		};
	}

	// Quiet right-aligned edit-labels popover trigger (rename custom labels or unpin)
	const editWrap = strip.createDiv('bc-dropdown');
	editWrap.style.flexShrink = '0';
	const editBtn = editWrap.createEl('button', {
		type: 'button',
		cls: 'bc-btn bc-btn-ghost bc-btn-icon',
		attr: { title: t('insp_edit_links'), 'aria-label': t('insp_edit_links') },
	});
	editBtn.style.cssText = 'width:26px;height:26px;min-height:26px;';
	createIcon(editBtn, 'pencil', 13);

	editBtn.onclick = (e) => {
		e.stopPropagation();
		if (closePopoverForHost(editWrap, 'bc-insp-links-edit')) return;
		const pop = createAnchoredPopover({ host: editWrap, key: 'bc-insp-links-edit', align: 'right', width: '272px' });
		const sec = pop.el.createDiv('bc-pop-section');
		const head = sec.createDiv({
			text: `${t('insp_pinned_links')} (${normalized.length}/${MAX_PINNED_LINKS})`,
			cls: 'bc-mono',
		});
		head.style.cssText = 'font-size:10.5px;text-transform:uppercase;color:var(--bc-ink-faint);';

		for (const item of normalized) {
			const row = sec.createDiv('bc-filter-row');
			const kEl = row.createSpan({ text: item.property, cls: 'bc-mono' });
			kEl.style.cssText = 'font-size:11px;color:var(--bc-ink-faint);min-width:74px;max-width:90px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';

			const inp = row.createEl('input', {
				type: 'text',
				cls: 'bc-input bc-mono',
				placeholder: item.property,
				value: item.label ?? '',
			});
			inp.style.cssText = 'flex:1;min-width:0;height:26px;min-height:26px;font-size:11px;';
			inp.onchange = () => {
				const list = normalizePinnedLinks(space.pinnedLinkProperties);
				const target = list.find(x => x.property === item.property);
				if (target) target.label = inp.value.trim() || undefined;
				space.pinnedLinkProperties = list;
				onChanged();
			};

			const del = row.createEl('button', { type: 'button', cls: 'bc-btn bc-btn-ghost bc-btn-danger bc-btn-icon' });
			del.style.cssText = 'width:24px;height:24px;min-height:24px;';
			createIcon(del, 'x', 13);
			del.onclick = () => {
				space.pinnedLinkProperties = normalizePinnedLinks(space.pinnedLinkProperties)
					.filter(x => x.property !== item.property);
				pop.close();
				onChanged();
			};
		}
	};
}
