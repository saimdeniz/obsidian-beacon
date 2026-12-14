import type {
	BackgroundMode,
	BeaconSettings,
	GradientStyle,
	ListPaginationMode,
	LocaleCode,
	SeasonTheme,
	ThemeMode,
} from '../types';
import { DEFAULT_AMBIENT, DEFAULT_BACKGROUND } from '../types';
import { AVAILABLE_LOCALES, setLocale, t } from '../i18n';
import {
	createEditorialColorPicker,
	createEditorialDropdown,
	createEditorialSegmented,
	createEditorialSlider,
	createEditorialToggle,
	createIcon,
} from '../ui/primitives';

export interface AppearanceTabParams {
	parent: HTMLElement;
	settings: BeaconSettings;
	activeBgTone: 'A' | 'B';
	onSelectBgTone: (tone: 'A' | 'B') => void;
	applyLiveTheme: () => void;
	rerender: () => void;
	onSave: (fullRefresh?: boolean) => Promise<void>;
}

/**
 * Settings -> Appearance & Studio Atmosphere tab (Unified Settings Studio v2):
 * Card 1: Interface & Navigation (2-col grid with real editorial dropdowns/segmented/toggles)
 * Card 2: Side-by-side Studio Accent Color & Studio Canvas Background studio
 * Card 3: Seasonal Ambient Themes with header-integrated Ambient Motion toggle
 */
export function renderAppearanceTab(params: AppearanceTabParams): void {
	const { parent, settings, activeBgTone, onSelectBgTone, applyLiveTheme, rerender, onSave } = params;

	const sec = parent.createDiv('bc-settings-section');

	// Page Header
	const head = sec.createDiv('bc-settings-head');
	const headLeft = head.createDiv('bc-settings-head-left');
	const h2 = headLeft.createDiv({ text: t('set_appearance'), cls: 'bc-display' });
	h2.style.cssText = 'margin:0;font-size:21px;line-height:1.2;';
	headLeft.createDiv({ text: t('set_appearance_sub'), cls: 'bc-settings-sub' });

	// ── Card 1: Interface & Navigation ──────────────────────────────────────
	const ifaceCard = sec.createDiv('bc-set-card');
	const ifaceHead = ifaceCard.createDiv('bc-set-card-head');
	const ifaceGrp = ifaceHead.createDiv('bc-set-card-title-group');
	ifaceGrp.createDiv({ text: t('set_app_interface'), cls: 'bc-set-card-title' });
	ifaceGrp.createDiv({ text: t('set_app_interface_desc'), cls: 'bc-set-card-desc' });

	const ifaceBody = ifaceCard.createDiv('bc-set-card-body');
	const ifaceGrid = ifaceBody.createDiv('bc-field-grid-2');

	// Theme Mode
	const themeBox = ifaceGrid.createDiv('bc-set-row-box');
	themeBox.createDiv({ text: t('set_theme_mode'), cls: 'bc-set-row-title' });
	createEditorialSegmented<ThemeMode>({
		parent: themeBox,
		value: settings.themeMode,
		options: [
			{ value: 'dark', label: t('set_theme_dark'), minWidth: '62px' },
			{ value: 'light', label: t('set_theme_light'), minWidth: '62px' },
		],
		onChange: async (mode) => {
			settings.themeMode = mode;
			applyLiveTheme();
			await onSave(false);
			rerender();
		},
	});

	// Interface Language (real Beacon Editorial Dropdown)
	const langBox = ifaceGrid.createDiv('bc-set-row-box');
	langBox.createDiv({ text: t('set_language'), cls: 'bc-set-row-title' });
	createEditorialDropdown({
		parent: langBox,
		align: 'right',
		minWidth: '138px',
		value: settings.locale,
		options: AVAILABLE_LOCALES.map(loc => ({ value: loc.code, label: loc.nativeName, meta: loc.code })),
		onChange: async (code) => {
			settings.locale = code as LocaleCode;
			setLocale(settings.locale);
			await onSave(true);
			rerender();
		},
	});

	// List Navigation Mode (stacked layout so segmented buttons never clip against description)
	const navMode: ListPaginationMode = settings.listNavigationMode ?? 'scroll';
	const navBox = ifaceGrid.createDiv('bc-set-row-box bc-set-row-stack');
	const navLeft = navBox.createDiv();
	navLeft.createDiv({ text: t('set_list_nav'), cls: 'bc-set-row-title' });
	navLeft.createDiv({ text: t('set_list_nav_desc'), cls: 'bc-set-row-desc' });
	createEditorialSegmented<ListPaginationMode>({
		parent: navBox,
		fullWidth: true,
		value: navMode,
		options: [
			{ value: 'scroll', label: t('set_list_nav_scroll') },
			{ value: 'pagination', label: t('set_list_nav_page') },
		],
		onChange: async (mode) => {
			settings.listNavigationMode = mode;
			if (mode === 'pagination' && !settings.listPageSize) {
				settings.listPageSize = 48;
			}
			await onSave(true);
			rerender();
		},
	});

	// Items per Page (aligned stacked card matching List Navigation height cleanly)
	const sizeBox = ifaceGrid.createDiv('bc-set-row-box bc-set-row-stack');
	if (navMode !== 'pagination') sizeBox.classList.add('is-disabled');
	const sizeTop = sizeBox.createDiv();
	sizeTop.createDiv({ text: t('set_page_size'), cls: 'bc-set-row-title' });
	sizeTop.createDiv({ text: t('set_list_nav_page'), cls: 'bc-set-row-desc' });
	const curSize = String(settings.listPageSize ?? 48);
	createEditorialSegmented<string>({
		parent: sizeBox,
		fullWidth: true,
		value: ['24', '48', '96', '120'].includes(curSize) ? curSize : '48',
		options: [
			{ value: '24', label: '24' },
			{ value: '48', label: '48' },
			{ value: '96', label: '96' },
			{ value: '120', label: '120' },
		],
		onChange: async (val) => {
			settings.listPageSize = Number(val) || 48;
			await onSave(true);
		},
	});

	// Full-Bleed Studio Header
	const hdrBox = ifaceBody.createDiv('bc-set-row-box');
	const hdrLeft = hdrBox.createDiv();
	hdrLeft.createDiv({ text: t('set_hide_view_header'), cls: 'bc-set-row-title' });
	hdrLeft.createDiv({ text: t('set_hide_view_header_desc'), cls: 'bc-set-row-desc' });
	createEditorialToggle({
		parent: hdrBox,
		checked: settings.hideViewHeader ?? true,
		onChange: async (on) => {
			settings.hideViewHeader = on;
			applyLiveTheme();
			await onSave(false);
		},
	});

	// ── Card 2: Side-by-Side Color & Canvas Studio ──────────────────────────
	const colorGrid = sec.createDiv('bc-set-color-grid');

	// Left: Studio Accent Color
	const accCard = colorGrid.createDiv('bc-set-card');
	const accHead = accCard.createDiv('bc-set-card-head');
	const accGrp = accHead.createDiv('bc-set-card-title-group');
	accGrp.createDiv({ text: t('set_accent'), cls: 'bc-set-card-title' });
	accGrp.createDiv({ text: t('set_accent_desc'), cls: 'bc-set-card-desc' });
	const accBody = accCard.createDiv('bc-set-card-body');
	createEditorialColorPicker({
		parent: accBody,
		hex: settings.accentHex,
		themeMode: settings.themeMode,
		onLiveChange: (hex) => { settings.accentHex = hex; applyLiveTheme(); },
		onCommit: async (hex) => { settings.accentHex = hex; applyLiveTheme(); await onSave(false); },
	});

	// Right: Studio Canvas Background
	const bg = settings.background ?? { ...DEFAULT_BACKGROUND };
	settings.background = bg;

	const bgCard = colorGrid.createDiv('bc-set-card');
	const bgHead = bgCard.createDiv('bc-set-card-head');
	const bgGrp = bgHead.createDiv('bc-set-card-title-group');
	bgGrp.createDiv({ text: t('set_canvas_bg'), cls: 'bc-set-card-title' });
	bgGrp.createDiv({ text: t('set_canvas_bg_desc'), cls: 'bc-set-card-desc' });

	createEditorialSegmented<BackgroundMode>({
		parent: bgHead,
		value: bg.mode,
		options: [
			{ value: 'default',  label: t('set_bg_default') },
			{ value: 'solid',    label: t('set_bg_solid') },
			{ value: 'gradient', label: t('set_bg_gradient') },
		],
		onChange: async (mode) => {
			bg.mode = mode;
			applyLiveTheme();
			await onSave(false);
			rerender();
		},
	});

	const bgBody = bgCard.createDiv('bc-set-card-body');
	if (bg.mode === 'default') {
		bgBody.createDiv({ text: t('set_app_bg_default_note'), cls: 'bc-set-empty-box' });
	} else if (bg.mode === 'solid') {
		createEditorialColorPicker({
			parent: bgBody,
			hex: bg.colorA,
			themeMode: settings.themeMode,
			onLiveChange: (hex) => { bg.colorA = hex; applyLiveTheme(); },
			onCommit: async (hex) => { bg.colorA = hex; applyLiveTheme(); await onSave(false); },
		});
	} else {
		// Single-column stacked controls inside half-width canvas card -> zero button clipping!
		const styleCol = bgBody.createDiv();
		const sLbl = styleCol.createDiv({ text: t('set_bg_style'), cls: 'bc-mono' });
		sLbl.style.cssText = 'font-size:10.5px;text-transform:uppercase;color:var(--bc-ink-faint);margin-bottom:5px;';
		createEditorialSegmented<GradientStyle>({
			parent: styleCol,
			fullWidth: true,
			value: bg.style,
			options: [
				{ value: 'top-glow', label: t('set_bg_top_glow') },
				{ value: 'diagonal', label: t('set_bg_diagonal') },
				{ value: 'radial',   label: t('set_bg_radial') },
			],
			onChange: async (st) => { bg.style = st; applyLiveTheme(); await onSave(false); },
		});

		const intCol = bgBody.createDiv();
		createEditorialSlider({
			parent: intCol,
			label: t('set_bg_intensity'),
			value: Math.round((bg.intensity ?? 0.35) * 100),
			min: 10,
			max: 75,
			step: 5,
			formatValue: (v) => `${v}%`,
			onChange: async (v) => { bg.intensity = v / 100; applyLiveTheme(); await onSave(false); },
		});

		const toneTabs = bgBody.createDiv('bc-tone-tabs');
		const mkToneBtn = (which: 'A' | 'B', label: string, hex: string) => {
			const btn = toneTabs.createEl('button', { type: 'button', cls: 'bc-btn bc-mono bc-tone-btn' });
			btn.dataset.active = String(activeBgTone === which);
			const sw = btn.createSpan('bc-tone-swatch');
			sw.style.background = hex;
			const txt = btn.createSpan({ text: `${label} (${hex})`, cls: 'bc-tone-label' });
			txt.title = `${label} (${hex})`;
			btn.onclick = () => { onSelectBgTone(which); rerender(); };
			return sw;
		};

		const swA = mkToneBtn('A', t('set_bg_color_a'), bg.colorA);
		const swB = mkToneBtn('B', t('set_bg_color_b'), bg.colorB);

		createEditorialColorPicker({
			parent: bgBody,
			hex: activeBgTone === 'A' ? bg.colorA : bg.colorB,
			themeMode: settings.themeMode,
			onLiveChange: (hex) => {
				if (activeBgTone === 'A') { bg.colorA = hex; swA.style.background = hex; }
				else { bg.colorB = hex; swB.style.background = hex; }
				applyLiveTheme();
			},
			onCommit: async (hex) => {
				if (activeBgTone === 'A') bg.colorA = hex;
				else bg.colorB = hex;
				applyLiveTheme();
				await onSave(false);
			},
		});
	}

	// ── Card 3: Seasonal Ambient Themes ─────────────────────────────────────
	const ambient = settings.ambient ?? { ...DEFAULT_AMBIENT };
	settings.ambient = ambient;

	const seasonCard = sec.createDiv('bc-set-card');
	const seasonHead = seasonCard.createDiv('bc-set-card-head');
	const sGrp = seasonHead.createDiv('bc-set-card-title-group');
	sGrp.createDiv({ text: t('set_season_heading'), cls: 'bc-set-card-title' });
	sGrp.createDiv({ text: t('set_season_desc'), cls: 'bc-set-card-desc' });

	if (ambient.season !== 'default') {
		const motionWrap = seasonHead.createDiv();
		motionWrap.style.cssText = 'display:inline-flex;align-items:center;gap:10px;';
		const mLbl = motionWrap.createSpan({ text: t('set_season_animated') });
		mLbl.style.cssText = 'font-size:12px;color:var(--bc-ink-muted);';
		createEditorialToggle({
			parent: motionWrap,
			checked: ambient.animated !== false,
			onChange: async (on) => {
				ambient.animated = on;
				applyLiveTheme();
				await onSave(false);
			},
		});
	}

	const seasonBody = seasonCard.createDiv('bc-set-card-body');
	const seasonGrid = seasonBody.createDiv('bc-season-grid');
	const seasons: { id: SeasonTheme; label: string; sub: string }[] = [
		{ id: 'default', label: t('set_season_default'), sub: t('set_season_default_sub') },
		{ id: 'winter',  label: t('set_season_winter'),  sub: t('set_season_winter_sub') },
		{ id: 'autumn',  label: t('set_season_autumn'),  sub: t('set_season_autumn_sub') },
		{ id: 'spring',  label: t('set_season_spring'),  sub: t('set_season_spring_sub') },
		{ id: 'summer',  label: t('set_season_summer'),  sub: t('set_season_summer_sub') },
	];

	for (const s of seasons) {
		const tile = seasonGrid.createEl('button', { type: 'button', cls: 'bc-season-tile' });
		tile.dataset.active = String(ambient.season === s.id);
		tile.dataset.season = s.id;
		const top = tile.createDiv('bc-season-tile-top');
		top.createSpan({ cls: 'bc-season-dot' });
		top.createSpan({ text: s.label });
		tile.createDiv({ text: s.sub, cls: 'bc-season-tile-sub' });
		tile.onclick = async () => {
			ambient.season = s.id;
			applyLiveTheme();
			await onSave(false);
			rerender();
		};
	}

	if (bg.mode !== 'default' && ambient.season !== 'default') {
		const info = seasonBody.createDiv('bc-set-info-strip');
		createIcon(info, 'sparkles', 13);
		info.createSpan({ text: t('set_app_season_preserved') });
	}
}
