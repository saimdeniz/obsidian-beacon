import type { BeaconSettings, SpaceConfig, StudioViewMode } from '../../types';
import { DEFAULT_PROFILE } from '../../types';
import type { SpaceIndex } from '../../core/SpaceIndex';
import { beaconExtensions, type BeaconSpaceViewExtension } from '../../core/ExtensionRegistry';
import { closePopoverForHost, createAnchoredPopover, createIcon } from '../../ui/primitives';
import { t } from '../../i18n';

export interface PersistentBannerSyncParams {
	settings: BeaconSettings;
	space: SpaceConfig | null;
	spaceIndex: SpaceIndex;
	activeView: StudioViewMode;
	activeAddonViewId?: string | null;
	onNavigateView: (view: StudioViewMode) => void;
	onOpenAddonView?: (addonViewId: string) => void;
	onOpenProfileSettings: () => void;
}

const ARCHIVE_VIEWS = new Set<StudioViewMode>(['profile', 'records', 'diary', 'notes', 'tags', 'addon']);

/**
 * Single persistent Archive Banner + Sub-Nav DOM controller mounted once inside `.bc-workspace`.
 * Mutating `.is-expanded` <-> `.is-compact` on the SAME live DOM element enables a genuine
 * silky-smooth CSS height & avatar transition when switching Profile <-> Library <-> History <-> Notes <-> Addon
 * with 0px horizontal tab shift!
 */
export class PersistentArchiveBanner {
	private hostEl: HTMLElement;
	private bannerEl: HTMLElement | null = null;
	private avatarEl: HTMLElement | null = null;
	private nameEl: HTMLElement | null = null;
	private bioSpanEl: HTMLElement | null = null;
	private barInnerEl: HTMLElement | null = null;
	private addonActionsHostEl: HTMLElement | null = null;
	private tabBtns = new Map<string, HTMLButtonElement>();
	private structuralKey = '';
	private subnavKey = '';
	private onNavigate: (v: StudioViewMode) => void = () => {};
	private onOpenAddon: (addonViewId: string) => void = () => {};
	private onOpenProfile: () => void = () => {};

	constructor(parent: HTMLElement) {
		this.hostEl = parent.createDiv('bc-shared-archive-shell');
		this.hostEl.style.display = 'none';
	}

	/** Returns the right-hand actions slot inside `.bc-archive-bar-inner` when an Addon Shell is active. */
	getAddonActionsHost(): HTMLElement | null {
		return this.addonActionsHostEl;
	}

	sync(params: PersistentBannerSyncParams): void {
		const {
			settings, space, spaceIndex, activeView, activeAddonViewId,
			onNavigateView, onOpenAddonView, onOpenProfileSettings,
		} = params;
		this.onNavigate = onNavigateView;
		this.onOpenAddon = onOpenAddonView ?? (() => {});
		this.onOpenProfile = onOpenProfileSettings;

		if (!space || !ARCHIVE_VIEWS.has(activeView)) {
			this.hostEl.style.display = 'none';
			return;
		}

		this.hostEl.style.display = '';
		const profile = { ...DEFAULT_PROFILE, ...(settings.profile ?? {}) };
		const showBanner = profile.showBanner !== false;
		const records = spaceIndex.getBaseRecords(space);
		const recordCount = records.length;

		const isAddonMode = activeView === 'addon';
		let activeAddonId = '';
		let activeAddonName = '';
		let addonGroupViews: BeaconSpaceViewExtension[] = [];
		let allAddonGroups: { addonId: string; addonName: string; views: BeaconSpaceViewExtension[] }[] = [];
		if (isAddonMode) {
			const activeExt = beaconExtensions.getSpaceViewById(activeAddonViewId);
			allAddonGroups = beaconExtensions.getAddonsWithSpaceViewsFor(space, records);
			const matchedGroup = (activeExt && allAddonGroups.find(g => g.addonId === activeExt.addonId)) ?? allAddonGroups[0];
			if (matchedGroup) {
				activeAddonId = matchedGroup.addonId;
				activeAddonName = matchedGroup.addonName;
				addonGroupViews = matchedGroup.views;
			}
		}

		const nextKey = [
			settings.locale,
			space.id,
			space.name,
			recordCount,
			showBanner ? '1' : '0',
			profile.displayName,
			profile.bio ?? '',
			profile.avatarPath ?? '',
			profile.bannerPath ?? '',
			profile.bannerFocusY ?? 35,
		].join('|');

		const nextSubnavKey = isAddonMode
			? `addon|${activeAddonId}|${allAddonGroups.map(g => `${g.addonId}:${g.addonName}`).join(';')}|${addonGroupViews.map(v => `${v.id}:${v.label}:${v.icon}`).join(',')}`
			: `archive|${settings.locale}|${space.features.diaryEnabled ? '1' : '0'}|${space.features.notesEnabled ? '1' : '0'}|${space.features.tagsEnabled !== false ? '1' : '0'}`;

		const isExpanded = activeView === 'profile';

		if (this.structuralKey !== nextKey) {
			this.structuralKey = nextKey;
			this.subnavKey = '';
			this.buildBannerShell(space, spaceIndex, profile, showBanner, recordCount, isExpanded);
		}

		if (this.subnavKey !== nextSubnavKey) {
			this.subnavKey = nextSubnavKey;
			this.buildSubNav(space, isAddonMode, activeAddonId, activeAddonName, addonGroupViews, allAddonGroups);
		}

		// Smoothly animate height & avatar size on the SAME DOM nodes!
		if (this.bannerEl) {
			this.bannerEl.classList.toggle('is-expanded', isExpanded);
			this.bannerEl.classList.toggle('is-compact', !isExpanded);
		}
		if (this.avatarEl) {
			this.avatarEl.classList.toggle('is-lg', isExpanded);
			this.avatarEl.classList.toggle('is-sm', !isExpanded);
		}
		if (this.nameEl) {
			this.nameEl.classList.toggle('is-lg', isExpanded);
			this.nameEl.classList.toggle('is-sm', !isExpanded);
		}
		if (this.bioSpanEl) {
			this.bioSpanEl.style.display = isExpanded ? '' : 'none';
		}

		const activeKey = isAddonMode ? (activeAddonViewId ?? addonGroupViews[0]?.id ?? '') : activeView;
		for (const [vid, btn] of this.tabBtns.entries()) {
			btn.dataset.active = String(vid === activeKey);
		}
	}

	private buildBannerShell(
		space: SpaceConfig,
		spaceIndex: SpaceIndex,
		profile: typeof DEFAULT_PROFILE,
		showBanner: boolean,
		recordCount: number,
		isExpanded: boolean,
	): void {
		this.hostEl.empty();
		this.bannerEl = null;
		this.avatarEl = null;
		this.nameEl = null;
		this.bioSpanEl = null;
		this.barInnerEl = null;
		this.addonActionsHostEl = null;
		this.tabBtns.clear();

		const displayName = profile.displayName.trim() || DEFAULT_PROFILE.displayName;
		const avatarSrc = profile.avatarPath ? spaceIndex.resolveImageSrc(profile.avatarPath) : null;
		const bannerSrc = profile.bannerPath ? spaceIndex.resolveImageSrc(profile.bannerPath) : null;
		const focusY = profile.bannerFocusY ?? 35;

		if (showBanner) {
			const banner = this.hostEl.createDiv(`bc-profile-banner ${isExpanded ? 'is-expanded' : 'is-compact'}${bannerSrc ? ' has-photo' : ''}`);
			this.bannerEl = banner;

			if (bannerSrc) {
				const img = banner.createEl('img', {
					cls: 'bc-profile-banner-img',
					attr: { src: bannerSrc, alt: '' },
				});
				img.style.objectPosition = `center ${focusY}%`;
				banner.createDiv('bc-profile-banner-scrim');
			} else {
				banner.createDiv('bc-profile-banner-fallback');
			}

			const inner = banner.createDiv('bc-profile-banner-inner');
			const idWrap = inner.createDiv('bc-hero-id');

			const av = idWrap.createDiv(`bc-hero-avatar ${isExpanded ? 'is-lg' : 'is-sm'}`);
			this.avatarEl = av;
			if (avatarSrc) {
				av.createEl('img', { attr: { src: avatarSrc, alt: displayName } });
			} else {
				av.createSpan({ text: displayName.slice(0, 1).toUpperCase(), cls: 'bc-display' });
			}

			const metaCol = idWrap.createDiv('bc-hero-meta-col');
			this.nameEl = metaCol.createDiv({
				text: displayName,
				cls: `bc-display bc-hero-name ${isExpanded ? 'is-lg' : 'is-sm'}`,
			});
			const sub = metaCol.createDiv('bc-hero-sub bc-mono');
			sub.createSpan({ text: space.name });
			sub.createSpan({ text: '·' });
			sub.createSpan({ text: t('notes_count', { count: recordCount }) });
			if (profile.bio?.trim()) {
				const bioWrap = sub.createSpan({ cls: 'bc-hero-bio-inline' });
				bioWrap.setText(`· ${profile.bio.trim()}`);
				this.bioSpanEl = bioWrap;
			}

			const editBtn = inner.createEl('button', {
				type: 'button',
				cls: 'bc-btn bc-profile-banner-edit',
			});
			createIcon(editBtn, 'image', 13);
			editBtn.createSpan({ text: t('prof_change_banner') });
			editBtn.onclick = () => this.onOpenProfile();
		}

		// Pixel-locked Archive / Addon Sub-Nav Bar (Full width aligned with Topbar & Library!)
		const bar = this.hostEl.createDiv('bc-archive-bar');
		this.barInnerEl = bar.createDiv('bc-archive-bar-inner');
	}

	private buildSubNav(
		space: SpaceConfig,
		isAddonMode: boolean,
		activeAddonId: string,
		addonName: string,
		addonViews: BeaconSpaceViewExtension[],
		allAddonGroups: { addonId: string; addonName: string; views: BeaconSpaceViewExtension[] }[],
	): void {
		if (!this.barInnerEl) return;
		this.barInnerEl.empty();
		this.tabBtns.clear();
		this.addonActionsHostEl = null;

		const tabsWrap = this.barInnerEl.createDiv('bc-archive-tabs');

		if (isAddonMode) {
			if (addonName) {
				if (allAddonGroups.length > 1) {
					const swBtn = tabsWrap.createEl('button', {
						type: 'button',
						cls: 'bc-archive-addon-switcher bc-mono',
					});
					swBtn.createSpan({ text: addonName });
					createIcon(swBtn, 'chevron-down', 11);
					swBtn.onclick = (e) => {
						e.stopPropagation();
						if (closePopoverForHost(swBtn, 'addon-shell-switcher')) return;
						const { el: pop, close } = createAnchoredPopover({
							host: swBtn,
							key: 'addon-shell-switcher',
							align: 'left',
							width: '196px',
						});
						const list = pop.createDiv('bc-dropdown-list');
						for (const grp of allAddonGroups) {
							const item = list.createEl('button', { type: 'button', cls: 'bc-dropdown-item' });
							item.dataset.active = String(grp.addonId === activeAddonId);
							item.createSpan({ text: grp.addonName });
							if (grp.views.length > 1) {
								const cnt = item.createSpan({ text: String(grp.views.length), cls: 'bc-mono' });
								cnt.style.cssText = 'font-size:11px;opacity:0.55;';
							}
							item.onclick = () => {
								close();
								if (grp.addonId !== activeAddonId && grp.views[0]) {
									this.onOpenAddon(grp.views[0].id);
								}
							};
						}
					};
				} else {
					tabsWrap.createSpan({ text: addonName, cls: 'bc-archive-addon-tag bc-mono' });
				}
			}
			for (const ext of addonViews) {
				const btn = tabsWrap.createEl('button', { type: 'button', cls: 'bc-archive-tab' });
				if (ext.icon) createIcon(btn, ext.icon, 13);
				btn.createSpan({ text: ext.label });
				btn.onclick = () => this.onOpenAddon(ext.id);
				this.tabBtns.set(ext.id, btn);
			}
			this.addonActionsHostEl = this.barInnerEl.createDiv('bc-archive-bar-actions');
			return;
		}

		const subTabs: { id: StudioViewMode; label: string; icon: string; visible: boolean }[] = [
			{ id: 'profile', label: t('nav_profile'), icon: 'user', visible: true },
			{ id: 'records', label: t('nav_records'), icon: 'layout-grid', visible: true },
			{ id: 'diary',   label: t('nav_diary'),   icon: 'history', visible: Boolean(space.features.diaryEnabled) },
			{ id: 'notes',   label: t('nav_notes'),   icon: 'file-text', visible: Boolean(space.features.notesEnabled) },
			{ id: 'tags',    label: t('nav_tags'),    icon: 'layers', visible: space.features.tagsEnabled !== false },
		];

		for (const tab of subTabs) {
			if (!tab.visible) continue;
			const btn = tabsWrap.createEl('button', { type: 'button', cls: 'bc-archive-tab' });
			createIcon(btn, tab.icon, 13);
			btn.createSpan({ text: tab.label });
			btn.onclick = () => this.onNavigate(tab.id);
			this.tabBtns.set(tab.id, btn);
		}
	}
}
