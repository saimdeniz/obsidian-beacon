import type { App } from 'obsidian';
import type { BeaconSettings } from '../types';
import { DEFAULT_PROFILE } from '../types';
import type { SpaceIndex } from '../core/SpaceIndex';
import {
	attachEditorialSuggester,
	createEditorialSegmented,
	createEditorialSlider,
	createEditorialToggle,
} from '../ui/primitives';
import { t } from '../i18n';
import { getVaultImages } from './VaultSuggester';

export interface ProfileTabParams {
	parent: HTMLElement;
	app: App;
	settings: BeaconSettings;
	spaceIndex: SpaceIndex;
	previewMode: 'expanded' | 'slim';
	onSelectPreviewMode: (mode: 'expanded' | 'slim') => void;
	onSave: (fullRefresh?: boolean) => Promise<void>;
	rerender: () => void;
}

/**
 * Settings -> Profile & Adaptive Banner tab (Unified Settings Studio v2):
 * Live Banner & Focal-Point preview card, Identity & Visual Media cards, and Framing controls.
 */
export function renderProfileTab(params: ProfileTabParams): void {
	const { parent, app, settings, spaceIndex, previewMode, onSelectPreviewMode, onSave, rerender } = params;
	const profile = settings.profile ?? { ...DEFAULT_PROFILE };
	settings.profile = profile;

	const sec = parent.createDiv('bc-settings-section');

	// Page Header
	const head = sec.createDiv('bc-settings-head');
	const headLeft = head.createDiv('bc-settings-head-left');
	const h2 = headLeft.createDiv({ text: t('set_profile_heading'), cls: 'bc-display' });
	h2.style.cssText = 'margin:0;font-size:21px;line-height:1.2;';
	headLeft.createDiv({ text: t('set_profile_sub'), cls: 'bc-settings-sub' });

	// ── Card 1: Live Banner Preview ─────────────────────────────────────────
	const previewCard = sec.createDiv('bc-set-card');
	const previewHead = previewCard.createDiv('bc-set-card-head');
	const pTitleGrp = previewHead.createDiv('bc-set-card-title-group');
	pTitleGrp.createDiv({ text: t('set_profile_preview'), cls: 'bc-set-card-title' });
	pTitleGrp.createDiv({ text: t('set_profile_preview_desc'), cls: 'bc-set-card-desc' });

	createEditorialSegmented<'expanded' | 'slim'>({
		parent: previewHead,
		value: previewMode,
		options: [
			{ value: 'expanded', label: t('set_profile_preview_expanded') },
			{ value: 'slim', label: t('set_profile_preview_slim') },
		],
		onChange: (mode) => {
			onSelectPreviewMode(mode);
			previewBox.dataset.mode = mode;
		},
	});

	const previewBody = previewCard.createDiv('bc-set-card-body');
	const previewBox = previewBody.createDiv('bc-prof-preview');
	previewBox.dataset.mode = previewMode;
	previewBox.dataset.hidden = String(profile.showBanner === false);

	const focalTag = previewBox.createSpan({ cls: 'bc-prof-preview-tag' });
	const contentRow = previewBox.createDiv('bc-prof-preview-content');
	const avatarEl = contentRow.createDiv('bc-prof-preview-avatar');
	const textCol = contentRow.createDiv();
	const namePreviewEl = textCol.createDiv({ cls: 'bc-prof-preview-name' });
	const bioPreviewEl = textCol.createDiv({ cls: 'bc-prof-preview-bio' });

	const syncPreview = () => {
		const bannerSrc = profile.bannerPath ? spaceIndex.resolveImageSrc(profile.bannerPath) : null;
		const focusY = profile.bannerFocusY ?? 35;
		if (bannerSrc) {
			previewBox.classList.remove('bc-prof-preview-fallback');
			previewBox.style.backgroundImage = `url("${bannerSrc.replace(/"/g, '\\"')}")`;
			previewBox.style.backgroundPosition = `center ${focusY}%`;
		} else {
			previewBox.classList.add('bc-prof-preview-fallback');
			previewBox.style.backgroundImage = '';
			previewBox.style.backgroundPosition = `center ${focusY}%`;
		}
		previewBox.dataset.hidden = String(profile.showBanner === false);
		focalTag.setText(
			profile.showBanner === false
				? `${t('set_prof_focal_y', { n: focusY })} · ${t('set_prof_banner_off')}`
				: t('set_prof_focal_y', { n: focusY }),
		);

		const displayName = (profile.displayName || DEFAULT_PROFILE.displayName).trim();
		namePreviewEl.setText(displayName);
		bioPreviewEl.setText(profile.bio ?? '');
		bioPreviewEl.style.display = profile.bio ? '' : 'none';

		avatarEl.empty();
		const avatarSrc = profile.avatarPath ? spaceIndex.resolveImageSrc(profile.avatarPath) : null;
		if (avatarSrc) {
			const img = avatarEl.createEl('img', { attr: { src: avatarSrc, alt: displayName } });
			img.onerror = () => {
				avatarEl.empty();
				avatarEl.setText(displayName.charAt(0).toUpperCase() || 'B');
			};
		} else {
			avatarEl.setText(displayName.charAt(0).toUpperCase() || 'B');
		}
	};

	syncPreview();

	// ── Row 2: Two-Column Identity + Visual Media Cards ─────────────────────
	const pairGrid = sec.createDiv('bc-field-grid-2');

	const mkField = (
		parentEl: HTMLElement,
		label: string,
		value: string,
		placeholder: string,
		onLive: (v: string) => void,
		onCommit: (v: string) => void,
		mono = false,
		suggestImages = false,
		maxLength?: number,
	) => {
		const block = parentEl.createDiv();
		const lblRow = block.createDiv();
		lblRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:5px;';
		const lbl = lblRow.createSpan({ text: label });
		lbl.style.cssText = 'font-size:11.5px;color:var(--bc-ink-muted);';

		let counterEl: HTMLSpanElement | null = null;
		const syncCounter = (len: number) => {
			if (!counterEl || !maxLength) return;
			counterEl.setText(`${len} / ${maxLength}`);
			counterEl.style.color = len >= maxLength ? 'var(--bc-accent)' : 'var(--bc-ink-faint)';
		};
		if (maxLength) {
			counterEl = lblRow.createSpan({ cls: 'bc-mono' });
			counterEl.style.cssText = 'font-size:10.5px;color:var(--bc-ink-faint);';
			syncCounter(value.length);
		}

		const inp = block.createEl('input', {
			type: 'text',
			cls: `bc-input ${mono ? 'bc-mono' : ''}`,
			placeholder,
			value: maxLength ? value.slice(0, maxLength) : value,
		});
		if (maxLength) inp.maxLength = maxLength;
		inp.style.width = '100%';
		inp.addEventListener('input', () => {
			if (maxLength && inp.value.length > maxLength) {
				inp.value = inp.value.slice(0, maxLength);
			}
			syncCounter(inp.value.length);
			onLive(inp.value);
		});
		inp.addEventListener('change', () => {
			const clean = maxLength ? inp.value.trim().slice(0, maxLength) : inp.value.trim();
			inp.value = clean;
			syncCounter(clean.length);
			onCommit(clean);
		});
		if (suggestImages) {
			attachEditorialSuggester({
				input: inp,
				cacheCandidates: true,
				getCandidates: () => getVaultImages(app),
				onSelect: (v) => { inp.value = v; onLive(v); onCommit(v); },
			});
		}
		return inp;
	};

	// Left Card: Identity
	const idCard = pairGrid.createDiv('bc-set-card');
	const idHead = idCard.createDiv('bc-set-card-head');
	const idGrp = idHead.createDiv('bc-set-card-title-group');
	idGrp.createDiv({ text: t('set_profile_identity'), cls: 'bc-set-card-title' });
	idGrp.createDiv({ text: t('set_profile_identity_desc'), cls: 'bc-set-card-desc' });
	const idBody = idCard.createDiv('bc-set-card-body');

	mkField(
		idBody,
		t('set_profile_name'),
		profile.displayName ?? '',
		'Explorer',
		(v) => { profile.displayName = v || DEFAULT_PROFILE.displayName; syncPreview(); },
		async (v) => { profile.displayName = v || DEFAULT_PROFILE.displayName; syncPreview(); await onSave(true); },
		false,
		false,
		40,
	);

	mkField(
		idBody,
		t('set_profile_bio'),
		profile.bio ?? '',
		t('set_profile_bio_ph'),
		(v) => { profile.bio = v; syncPreview(); },
		async (v) => { profile.bio = v; syncPreview(); await onSave(false); },
		false,
		false,
		120,
	);

	// Right Card: Avatar & Banner Media
	const mediaCard = pairGrid.createDiv('bc-set-card');
	const mediaHead = mediaCard.createDiv('bc-set-card-head');
	const mediaGrp = mediaHead.createDiv('bc-set-card-title-group');
	mediaGrp.createDiv({ text: t('set_profile_media'), cls: 'bc-set-card-title' });
	mediaGrp.createDiv({ text: t('set_profile_media_desc'), cls: 'bc-set-card-desc' });
	const mediaBody = mediaCard.createDiv('bc-set-card-body');

	mkField(
		mediaBody,
		t('set_profile_avatar'),
		profile.avatarPath ?? '',
		t('set_profile_banner_ph'),
		(v) => { profile.avatarPath = v.trim(); syncPreview(); },
		async (v) => { profile.avatarPath = v; syncPreview(); await onSave(true); },
		true,
		true,
	);

	mkField(
		mediaBody,
		t('set_profile_banner'),
		profile.bannerPath ?? '',
		t('set_profile_banner_ph'),
		(v) => { profile.bannerPath = v.trim(); syncPreview(); },
		async (v) => { profile.bannerPath = v; syncPreview(); await onSave(true); },
		true,
		true,
	);

	// ── Card 3: Banner Framing & Behavior ───────────────────────────────────
	const frameCard = sec.createDiv('bc-set-card');
	const frameHead = frameCard.createDiv('bc-set-card-head');
	const frameGrp = frameHead.createDiv('bc-set-card-title-group');
	frameGrp.createDiv({ text: t('set_profile_framing'), cls: 'bc-set-card-title' });
	frameGrp.createDiv({ text: t('set_profile_framing_desc'), cls: 'bc-set-card-desc' });
	const frameBody = frameCard.createDiv('bc-set-card-body');

	const sliderHost = frameBody.createDiv();
	createEditorialSlider({
		parent: sliderHost,
		label: t('set_profile_banner_focus'),
		value: profile.bannerFocusY ?? 35,
		min: 0,
		max: 100,
		step: 5,
		formatValue: (v) => `${v}%`,
		onChange: async (v) => {
			profile.bannerFocusY = v;
			syncPreview();
			await onSave(true);
		},
	});

	const showRow = frameBody.createDiv('bc-set-row-box');
	const showLeft = showRow.createDiv();
	showLeft.createDiv({ text: t('set_profile_show_banner'), cls: 'bc-set-row-title' });
	showLeft.createDiv({ text: t('set_profile_show_banner_desc'), cls: 'bc-set-row-desc' });
	createEditorialToggle({
		parent: showRow,
		checked: profile.showBanner !== false,
		onChange: async (on) => {
			profile.showBanner = on;
			syncPreview();
			await onSave(true);
			rerender();
		},
	});
}
