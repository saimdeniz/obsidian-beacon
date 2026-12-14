import type { BeaconSettings } from '../types';
import type { SpaceIndex } from '../core/SpaceIndex';
import { beaconExtensions } from '../core/ExtensionRegistry';
import { createEditorialToggle, createIcon } from '../ui/primitives';
import { formatLocaleNumber, t } from '../i18n';

export interface AddonsTabParams {
	parent: HTMLElement;
	settings: BeaconSettings;
	spaceIndex: SpaceIndex;
	editingAddonId: string | null;
	onSelectAddon: (id: string | null) => void;
	rerender: () => void;
	onSave: (fullRefresh?: boolean) => Promise<void>;
}

/**
 * Renders the Settings -> Addons Master-Detail tab (1:1 visual parity with SpacesTab):
 * - Left sticky rail: installed Beacon addons with live status dot & linked space count
 * - Right Studio Card: Enable/Disable toggle + Beacon-owned Linked Spaces selector + Addon settings UI
 */
export function renderAddonsTab(params: AddonsTabParams): (() => void) | null {
	const { parent, settings, spaceIndex, editingAddonId, onSelectAddon, rerender, onSave } = params;
	let addonSettingsCleanup: (() => void) | null = null;

	const sec = parent.createDiv('bc-settings-section');

	const head = sec.createDiv('bc-settings-head');
	const headLeft = head.createDiv('bc-settings-head-left');
	const h2 = headLeft.createDiv({ text: t('set_addons_heading'), cls: 'bc-display' });
	h2.style.cssText = 'margin:0;font-size:21px;line-height:1.2;';
	headLeft.createDiv({ text: t('set_addons_sub'), cls: 'bc-settings-sub' });

	const addons = beaconExtensions.getAddons();
	if (!addons.length) {
		const empty = sec.createDiv('bc-empty-state');
		const ico = empty.createDiv();
		ico.style.cssText = 'color:var(--bc-ink-faint);opacity:0.7;';
		createIcon(ico, 'puzzle', 22);
		empty.createDiv({ text: t('set_addons_heading'), cls: 'bc-empty-title' });
		empty.createDiv({ text: t('set_addons_empty'), cls: 'bc-empty-desc' });
		return null;
	}

	const activeAddon = addons.find(a => a.id === editingAddonId) ?? addons[0];
	onSelectAddon(activeAddon.id);

	const resolveLinkedIds = (addonId: string): string[] => {
		const cfg = settings.addonConfig?.[addonId];
		if (Array.isArray(cfg?.linkedSpaceIds)) {
			return cfg.linkedSpaceIds.filter(id => settings.spaces.some(sp => sp.id === id));
		}
		const manifest = beaconExtensions.getAddonById(addonId);
		const matched: string[] = [];
		for (const sp of settings.spaces) {
			const recs = spaceIndex.getBaseRecords(sp);
			try {
				if (manifest?.defaultMatchesSpace ? manifest.defaultMatchesSpace(sp, recs) : true) {
					matched.push(sp.id);
				}
			} catch { /* ignore matcher error */ }
		}
		return matched;
	};

	const ensureAddonCfg = (addonId: string) => {
		if (!settings.addonConfig) settings.addonConfig = {};
		if (!settings.addonConfig[addonId]) {
			settings.addonConfig[addonId] = { enabled: true };
		}
		return settings.addonConfig[addonId];
	};

	const layout = sec.createDiv('bc-spaces-layout');
	const listCol = layout.createDiv('bc-spaces-list');
	const editorCard = layout.createDiv('bc-set-card');

	// ── Left Sticky Addon Rail ──────────────────────────────────────────────
	for (const addon of addons) {
		const enabled = beaconExtensions.isAddonEnabled(addon.id);
		const linkedIds = resolveLinkedIds(addon.id);
		const linkedNames = settings.spaces
			.filter(sp => linkedIds.includes(sp.id))
			.map(sp => sp.name);

		const item = listCol.createDiv('bc-space-item');
		item.dataset.active = String(addon.id === activeAddon.id);

		const left = item.createDiv();
		left.style.minWidth = '0';

		const nameRow = left.createDiv('bc-addon-rail-name');
		const dot = nameRow.createSpan('bc-addon-dot');
		dot.dataset.enabled = String(enabled);
		const nameEl = nameRow.createSpan({ text: addon.name });
		nameEl.style.cssText = 'font-size:13px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';

		const subTxt = `${linkedNames.length ? linkedNames.join(', ') : '—'} · v${addon.version}`;
		const metaEl = left.createDiv({ text: subTxt, cls: 'bc-mono' });
		metaEl.style.cssText = 'font-size:10.5px;color:var(--bc-ink-faint);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-top:2px;';

		item.createSpan({ text: String(linkedIds.length), cls: 'bc-space-item-cnt' });
		item.onclick = () => {
			onSelectAddon(addon.id);
			rerender();
		};
	}

	// ── Right Unified Addon Detail Card (Matches SpacesTab .bc-set-card-head + .bc-set-card-body) ─
	const enabled = beaconExtensions.isAddonEnabled(activeAddon.id);
	const linkedIds = resolveLinkedIds(activeAddon.id);

	const cardHead = editorCard.createDiv('bc-set-card-head bc-set-card-head-col');
	const topBar = cardHead.createDiv('bc-addon-detail-head');
	topBar.style.cssText = 'border-bottom:none;padding-bottom:0;';
	const topLeft = topBar.createDiv('bc-addon-detail-id');
	topLeft.createSpan({ text: activeAddon.name, cls: 'bc-addon-detail-title' });
	const statusText = activeAddon.getStatusText?.();
	const pillText = enabled
		? (statusText ? `${t('set_addon_active')} · ${statusText}` : `${t('set_addon_active')} · v${activeAddon.version}`)
		: t('set_addon_disabled');
	const statusPill = topLeft.createSpan({ text: pillText, cls: 'bc-set-pill bc-mono' });
	if (!enabled) statusPill.style.opacity = '0.6';

	const topRight = topBar.createDiv('bc-addon-detail-toggle');
	topRight.createSpan({ text: t('set_addon_enabled'), cls: 'bc-mono' })
		.style.cssText = 'font-size:11px;color:var(--bc-ink-muted);';
	createEditorialToggle({
		parent: topRight,
		checked: enabled,
		onChange: async (on) => {
			const cfg = ensureAddonCfg(activeAddon.id);
			cfg.enabled = on;
			await onSave(true);
			beaconExtensions.emitChange();
			rerender();
		},
	});

	if (activeAddon.description) {
		cardHead.createDiv({ text: activeAddon.description, cls: 'bc-settings-sub' });
	}

	const cardBody = editorCard.createDiv('bc-set-card-body');

	// Beacon-Owned Linked Spaces Selector
	const linkSec = cardBody.createDiv('bc-addon-link-sec');
	linkSec.style.paddingTop = '0';
	const linkLbl = linkSec.createDiv({ text: t('set_addon_linked_spaces'), cls: 'bc-mono bc-addon-sec-lbl' });
	linkLbl.style.marginBottom = '3px';
	linkSec.createDiv({ text: t('set_addon_linked_spaces_desc'), cls: 'bc-settings-sub' })
		.style.marginBottom = '8px';

	const chipsWrap = linkSec.createDiv('bc-addon-space-chips');
	for (const sp of settings.spaces) {
		const isLinked = linkedIds.includes(sp.id);
		const cnt = spaceIndex.getBaseRecords(sp).length;
		const chip = chipsWrap.createEl('button', {
			type: 'button',
			cls: 'bc-addon-space-chip',
		});
		chip.dataset.active = String(isLinked);
		if (isLinked) createIcon(chip, 'check', 12);
		chip.createSpan({ text: sp.name });
		chip.createSpan({ text: formatLocaleNumber(cnt), cls: 'bc-mono bc-addon-space-cnt' });
		chip.onclick = async () => {
			const cfg = ensureAddonCfg(activeAddon.id);
			const next = new Set(resolveLinkedIds(activeAddon.id));
			if (next.has(sp.id)) next.delete(sp.id);
			else next.add(sp.id);
			cfg.linkedSpaceIds = Array.from(next);
			await onSave(true);
			beaconExtensions.emitChange();
			rerender();
		};
	}

	// Addon-Provided Settings Body (rendered via Beacon's api.ui primitives!)
	const bodyHost = cardBody.createDiv('bc-addon-settings-body');
	if (!enabled) {
		bodyHost.style.opacity = '0.5';
		bodyHost.style.pointerEvents = 'none';
	}

	if (activeAddon.renderSettings) {
		try {
			const cleanup = activeAddon.renderSettings({
				container: bodyHost,
				ui: beaconExtensions.sharedUI,
				spaces: settings.spaces,
				linkedSpaceIds: linkedIds,
			});
			if (typeof cleanup === 'function') addonSettingsCleanup = cleanup;
		} catch (err) {
			console.error(`[Beacon] Addon "${activeAddon.id}" settings failed:`, err);
			bodyHost.createDiv({ text: t('addon_unavailable'), cls: 'bc-mono' });
		}
	} else {
		const noSet = bodyHost.createDiv({ text: t('set_addon_no_settings'), cls: 'bc-mono' });
		noSet.style.cssText = 'font-size:11.5px;color:var(--bc-ink-faint);padding:12px 0;';
	}

	return addonSettingsCleanup;
}
