import { deriveAccentPalette, hexToHsl, hslToHex } from '../../core/ColorEngine';
import type { ThemeMode } from '../../types';
import { t } from '../../i18n';

/**
 * Custom 2D Editorial Color Picker (HSL Saturation/Lightness plane + Hue rail + Hex input).
 * Strictly zero native Win32 <input type="color"> chrome.
 */
export function createEditorialColorPicker(params: {
	parent: HTMLElement;
	hex: string;
	themeMode: ThemeMode;
	onLiveChange: (hex: string) => void;
	onCommit: (hex: string) => void;
}): HTMLElement {
	const { parent, themeMode, onLiveChange, onCommit } = params;
	const hsl = hexToHsl(params.hex) ?? { h: 11, s: 66, l: 47 };
	let curH = hsl.h;
	let curS = hsl.s;
	let curL = hsl.l;

	const wrap = parent.createDiv('bc-color-picker');
	const left = wrap.createDiv();

	const svPlane = left.createDiv('bc-sv-plane');
	const svCursor = svPlane.createDiv('bc-sv-cursor');

	const hueRail = left.createDiv('bc-hue-rail');
	const hueThumb = hueRail.createDiv('bc-hue-thumb');

	// Right: live derived ramp + Hex input
	const right = wrap.createDiv('bc-ramp-preview');
	const rampTop = right.createDiv();
	const rampLabel = rampTop.createDiv({ text: t('set_derived_ramp'), cls: 'bc-mono' });
	rampLabel.style.fontSize = '11px';
	rampLabel.style.textTransform = 'uppercase';
	rampLabel.style.color = 'var(--bc-ink-faint)';
	rampLabel.style.marginBottom = '8px';

	const swatchesEl = rampTop.createDiv('bc-ramp-swatches');
	const swatches: HTMLElement[] = [];
	for (let i = 0; i < 5; i++) {
		swatches.push(swatchesEl.createDiv('bc-ramp-swatch'));
	}

	const hexRow = right.createDiv();
	hexRow.style.display = 'flex';
	hexRow.style.alignItems = 'center';
	hexRow.style.gap = '8px';

	const activeSwatch = hexRow.createSpan();
	activeSwatch.style.width = '24px';
	activeSwatch.style.height = '24px';
	activeSwatch.style.border = '1px solid var(--bc-border-strong)';
	activeSwatch.style.flexShrink = '0';

	const hexInput = hexRow.createEl('input', {
		type: 'text',
		cls: 'bc-input bc-mono',
		attr: { maxlength: '7' },
	});
	hexInput.style.flex = '1';
	hexInput.style.minWidth = '0';

	const syncVisuals = (notifyLive: boolean) => {
		const hex = hslToHex(curH, curS, curL);
		const derived = deriveAccentPalette(hex, themeMode);
		svPlane.style.background = `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${curH}, 100%, 50%))`;
		svCursor.style.left = `${curS}%`;
		svCursor.style.top = `${Math.max(0, Math.min(100, 100 - ((curL - 18) / 70) * 100))}%`;
		hueThumb.style.left = `${(curH / 360) * 100}%`;
		activeSwatch.style.background = derived.accent;
		hexInput.value = hex.toUpperCase();

		const rampColors = ['var(--bc-heat-0)', derived.heat1, derived.heat2, derived.heat3, derived.heat4];
		swatches.forEach((sEl, idx) => { sEl.style.background = rampColors[idx]; });
		if (notifyLive) onLiveChange(hex);
	};

	let activeCleanup: (() => void) | null = null;

	const pickSV = (clientX: number, clientY: number) => {
		const rect = svPlane.getBoundingClientRect();
		const x = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
		const y = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
		curS = Math.round(x * 100);
		curL = Math.round((1 - y) * 70 + 18);
		syncVisuals(true);
	};

	const pickHue = (clientX: number) => {
		const rect = hueRail.getBoundingClientRect();
		const x = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
		curH = Math.round(x * 360);
		syncVisuals(true);
	};

	const startDrag = (onDrag: (ev: MouseEvent) => void) => {
		activeCleanup?.();
		const doc = wrap.ownerDocument;
		const win = doc.defaultView;

		let finished = false;
		const cleanup = (commit: boolean) => {
			if (finished) return;
			finished = true;
			doc.removeEventListener('mousemove', onMove);
			doc.removeEventListener('mouseup', onUp);
			win?.removeEventListener('blur', onBlur);
			if (activeCleanup === cancelCleanup) activeCleanup = null;
			if (commit && wrap.isConnected) {
				onCommit(hslToHex(curH, curS, curL));
			}
		};
		const cancelCleanup = () => cleanup(false);

		const onMove = (ev: MouseEvent) => {
			if (!wrap.isConnected) {
				cleanup(false);
				return;
			}
			onDrag(ev);
		};
		const onUp = () => cleanup(true);
		const onBlur = () => cleanup(true);

		activeCleanup = cancelCleanup;
		doc.addEventListener('mousemove', onMove);
		doc.addEventListener('mouseup', onUp);
		win?.addEventListener('blur', onBlur);
	};

	svPlane.addEventListener('mousedown', (e) => {
		e.preventDefault();
		pickSV(e.clientX, e.clientY);
		startDrag((ev) => pickSV(ev.clientX, ev.clientY));
	});

	hueRail.addEventListener('mousedown', (e) => {
		e.preventDefault();
		pickHue(e.clientX);
		startDrag((ev) => pickHue(ev.clientX));
	});

	hexInput.addEventListener('change', () => {
		const parsed = hexToHsl(hexInput.value.trim());
		if (parsed) {
			curH = parsed.h;
			curS = parsed.s;
			curL = parsed.l;
			syncVisuals(true);
			onCommit(hslToHex(curH, curS, curL));
		} else {
			syncVisuals(false);
		}
	});

	syncVisuals(false);
	return wrap;
}
