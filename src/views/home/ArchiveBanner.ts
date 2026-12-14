import type { BeaconSettings, SpaceConfig, StudioViewMode } from '../../types';
import { DEFAULT_PROFILE } from '../../types';
import type { SpaceIndex } from '../../core/SpaceIndex';
import { createIcon } from '../../ui/primitives';
import { t } from '../../i18n';

export interface PersistentBannerSyncParams {
	settings: BeaconSettings;
	space: SpaceConfig | null;
	spaceIndex: SpaceIndex;
	activeView: StudioViewMode;
	onNavigateView: (view: StudioViewMode) => void;
	onOpenProfileSettings: () => void;
}

const ARCHIVE_VIEWS = new Set<StudioViewMode>(['profile', 'records', 'diary', 'notes', 'tags']);

/**
 * Single persistent Archive Banner + Sub-Nav DOM controller mounted once inside `.bc-workspace`.
 * Mutating `.is-expanded` <-> `.is-compact` on the SAME live DOM element enables a genuine
 * silky-smooth CSS height & avatar transition when switching Profile <-> Library <-> History <-> Notes
 * with 0px horizontal tab shift!
 */
export class PersistentArchiveBanner {
	private hostEl: HTMLElement;
	private bannerEl: HTMLElement | null = null;
	private avatarEl: HTMLElement | null = null;
	private nameEl: HTMLElement | null = null;
	private bioSpanEl: HTMLElement | null = null;
	private tabBtns = new Map<StudioViewMode, HTMLButtonElement>();
	private structuralKey = '';
	private onNavigate: (v: StudioViewMode) => void = () => {};
	private onOpenProfile: () => void = () => {};

	constructor(parent: HTMLElement) {
		this.hostEl = parent.createDiv('bc-shared-archive-shell');
		this.hostEl.style.display = 'none';
	}

	sync(params: PersistentBannerSyncParams): void {
		const { settings, space, spaceIndex, activeView, onNavigateView, onOpenProfileSettings } = params;
		this.onNavigate = onNavigateView;
		this.onOpenProfile = onOpenProfileSettings;

		if (!space || !ARCHIVE_VIEWS.has(activeView)) {
			this.hostEl.style.display = 'none';
			return;
		}

		this.hostEl.style.display = '';
		const profile = { ...DEFAULT_PROFILE, ...(settings.profile ?? {}) };
		const showBanner = profile.showBanner !== false;
		const recordCount = spaceIndex.getBaseRecords(space).length;
		const nextKey = [
			settings.locale,
			space.id,
			space.name,
			recordCount,
			space.features.diaryEnabled ? '1' : '0',
			space.features.notesEnabled ? '1' : '0',
			space.features.tagsEnabled !== false ? '1' : '0',
			showBanner ? '1' : '0',
			profile.displayName,
			profile.bio ?? '',
			profile.avatarPath ?? '',
			profile.bannerPath ?? '',
			profile.bannerFocusY ?? 35,
		].join('|');

		const isExpanded = activeView === 'profile';

		if (this.structuralKey !== nextKey) {
			this.structuralKey = nextKey;
			this.buildDom(space, spaceIndex, profile, showBanner, recordCount, isExpanded);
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

		for (const [vid, btn] of this.tabBtns.entries()) {
			btn.dataset.active = String(vid === activeView);
		}
	}

	private buildDom(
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

		// Pixel-locked Archive Sub-Nav Bar (Full width aligned with Topbar & Library!)
		const bar = this.hostEl.createDiv('bc-archive-bar');
		const barInner = bar.createDiv('bc-archive-bar-inner');
		const tabsWrap = barInner.createDiv('bc-archive-tabs');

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
