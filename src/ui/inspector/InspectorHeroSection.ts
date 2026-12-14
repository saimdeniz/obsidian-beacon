import type { SpaceConfig, VaultRecord } from '../../types';
import type { SpaceIndex } from '../../core/SpaceIndex';
import { FormulaEngine } from '../../core/FormulaEngine';
import { toFiniteNumber } from '../../core/DateUtils';
import { appendStarRating, getSpaceRatingConfig, normalizeToFiveStars } from '../../core/RatingUtils';
import { createIcon } from '../primitives';
import { renderInspectorLinksBar } from '../InspectorLinksBar';
import { t } from '../../i18n';

export interface InspectorHeaderParams {
	drawer: HTMLElement;
	rec: VaultRecord;
	space: SpaceConfig;
	onOpenNote: () => void;
	/** Serendipity: shown only when provided. */
	onPickAnother?: () => void;
	onClose: () => void;
}

/** Renders the minimalist fixed top header bar of SideInspector (crumb + icon-only Open + Close ×). */
export function renderInspectorHeader(params: InspectorHeaderParams): void {
	const { drawer, rec, space, onOpenNote, onPickAnother, onClose } = params;

	const head = drawer.createDiv('bc-inspector-head');
	const crumb = head.createSpan({
		text: `${t('inspector_label').toUpperCase()} · ${String(rec.fileFields['file.folder'] ?? '') || space.name}`,
		cls: 'bc-mono',
	});
	crumb.style.fontSize = '11px';
	crumb.style.color = 'var(--bc-accent)';
	crumb.style.overflow = 'hidden';
	crumb.style.textOverflow = 'ellipsis';
	crumb.style.whiteSpace = 'nowrap';

	const headBtns = head.createDiv('bc-insp-head-btns');

	if (onPickAnother) {
		const pickBtn = headBtns.createEl('button', {
			type: 'button',
			cls: 'bc-insp-ico-btn',
			attr: { title: t('insp_pick_another'), 'aria-label': t('insp_pick_another') },
		});
		createIcon(pickBtn, 'shuffle', 15);
		pickBtn.onclick = (e) => {
			e.stopPropagation();
			onPickAnother();
		};
	}

	const openBtn = headBtns.createEl('button', {
		type: 'button',
		cls: 'bc-insp-ico-btn is-accent',
		attr: { title: t('inspector_open'), 'aria-label': t('inspector_open') },
	});
	createIcon(openBtn, 'external-link', 15);
	openBtn.onclick = () => onOpenNote();

	const closeBtn = headBtns.createEl('button', {
		type: 'button',
		cls: 'bc-insp-ico-btn',
		attr: { title: 'Close (Esc)', 'aria-label': 'Close' },
	});
	createIcon(closeBtn, 'x', 15);
	closeBtn.onclick = onClose;
}

export interface InspectorHeroParams {
	body: HTMLElement;
	rec: VaultRecord;
	space: SpaceConfig;
	spaceIndex: SpaceIndex;
	writeProp: (key: string, nextValue: unknown, rerenderSelf?: boolean) => Promise<void>;
	onToggleFavorite: () => void;
	onLinksChanged: () => void;
}

/** Renders Layer 1: Atmospheric Mini-Hero (cover with corner favorite badge, title, path, 5★ rating) + Pinned Quick-Link Strip. */
export function renderInspectorHero(params: InspectorHeroParams): void {
	const { body, rec, space, spaceIndex, writeProp, onToggleFavorite, onLinksChanged } = params;

	const isFav = () => (space.pinnedFavorites ?? []).includes(rec.filePath);
	const wireFavButton = (btn: HTMLButtonElement) => {
		const syncFavState = (active: boolean) => {
			btn.dataset.active = String(active);
			btn.classList.toggle('is-fav', active);
			btn.title = active ? t('fav_remove') : t('fav_add');
			btn.setAttribute('aria-label', btn.title);
		};
		syncFavState(isFav());
		btn.onclick = (e) => {
			e.stopPropagation();
			const cur = [...(space.pinnedFavorites ?? [])];
			const idx = cur.indexOf(rec.filePath);
			if (idx >= 0) cur.splice(idx, 1);
			else cur.push(rec.filePath);
			space.pinnedFavorites = cur;
			syncFavState(idx < 0);
			onToggleFavorite();
		};
	};

	const hero = body.createDiv('bc-insp-hero');
	const coverKey = space.roles.coverImage;
	const coverSrc = coverKey ? spaceIndex.resolveImageSrc(rec.fields[coverKey]) : null;
	const glow = hero.createDiv('bc-insp-hero-glow');
	if (coverSrc) {
		const safeBgUrl = coverSrc.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
		glow.style.backgroundImage = `url("${safeBgUrl}")`;
		const coverWrap = hero.createDiv('bc-insp-cover-wrap');
		coverWrap.createEl('img', {
			cls: 'bc-inspector-cover',
			attr: { src: coverSrc, alt: rec.title },
		});
		const favBtn = coverWrap.createEl('button', {
			type: 'button',
			cls: 'bc-cover-fav-btn',
		});
		createIcon(favBtn, 'heart', 12);
		wireFavButton(favBtn);
	}

	const heroMeta = hero.createDiv('bc-insp-hero-info');
	const titleRow = heroMeta.createDiv('bc-insp-title-row');
	const h2 = titleRow.createDiv({ text: rec.title, cls: 'bc-display' });
	h2.style.fontSize = '21px';
	h2.style.lineHeight = '1.2';

	// Fallback Favorite Heart next to title when note has no cover image
	if (!coverSrc) {
		const favBtn = titleRow.createEl('button', {
			type: 'button',
			cls: 'bc-insp-ico-btn bc-fav-heart-btn',
		});
		favBtn.style.flexShrink = '0';
		createIcon(favBtn, 'heart', 14);
		wireFavButton(favBtn);
	}

	const pathEl = heroMeta.createDiv({ text: rec.filePath, cls: 'bc-mono' });
	pathEl.style.fontSize = '11px';
	pathEl.style.color = 'var(--bc-ink-faint)';
	pathEl.style.wordBreak = 'break-all';

	// Interactive Click-to-Rate 5★ Control (when Space configures diaryRatingField)
	const { field: ratingField, scale: ratingScale } = getSpaceRatingConfig(space);
	if (ratingField) {
		renderHeroRatingControl({
			parent: heroMeta,
			rec,
			space,
			ratingField,
			ratingScale,
			writeProp,
		});
	}

	// Fixed-alignment full-width Pinned Quick-Link Strip directly below Hero
	renderInspectorLinksBar({
		parent: body,
		space,
		record: rec,
		onChanged: onLinksChanged,
	});
}

export interface HeroRatingControlParams {
	parent: HTMLElement;
	rec: VaultRecord;
	space: SpaceConfig;
	ratingField: string;
	ratingScale: number;
	writeProp: (key: string, nextValue: unknown, rerenderSelf?: boolean) => Promise<void>;
}

/** Interactive Click-to-Rate 5★ Control reusing RatingUtils star SVG rendering. */
export function renderHeroRatingControl(params: HeroRatingControlParams): void {
	const { parent, rec, space, ratingField, ratingScale, writeProp } = params;
	const isWritable = !ratingField.startsWith('formula.') && !ratingField.startsWith('file.');
	const rawVal = FormulaEngine.getRecordValue(rec, ratingField, space.formulas);
	const rawNum = toFiniteNumber(rawVal);
	const currentStars = normalizeToFiveStars(rawVal, ratingScale) ?? 0;

	const bar = parent.createDiv('bc-insp-stars');

	const starsWrap = bar.createDiv();
	starsWrap.style.display = 'inline-flex';
	starsWrap.style.alignItems = 'center';
	starsWrap.style.gap = '1px';

	const starBtns: HTMLButtonElement[] = [];
	let lastPaintedStars = -1;

	const getStarValue = (btn: HTMLButtonElement, starIndex: number, e: MouseEvent): number => {
		const rect = btn.getBoundingClientRect();
		return (e.clientX - rect.left) < rect.width / 2 ? starIndex - 0.5 : starIndex;
	};
	const starsToScaled = (stars: number): number =>
		Math.round(((stars / 5) * ratingScale) * 10) / 10;
	const fmtScore = (n: number): string =>
		Number.isInteger(n) ? String(n) : n.toFixed(1);
	const formatPreview = (stars: number, scaled: number): string =>
		ratingScale === 5
			? `${fmtScore(scaled)} / 5`
			: `${fmtScore(scaled)} / ${ratingScale} (${fmtScore(stars)}★)`;

	const paintStars = (displayStars: number) => {
		if (displayStars === lastPaintedStars) return;
		lastPaintedStars = displayStars;

		// Reuse shared star SVG cluster generator from RatingUtils (no duplicated polygon/clipPath SVG markup)
		const scratch = document.createElement('span');
		const cluster = appendStarRating(scratch, displayStars, 5, 15);
		const svgs = Array.from(cluster.children) as SVGSVGElement[];

		for (let i = 1; i <= 5; i++) {
			const btn = starBtns[i - 1];
			const svg = svgs[i - 1];
			if (!btn || !svg) continue;
			btn.empty();
			btn.style.color = '';

			if (displayStars >= i) {
				btn.dataset.filled = 'true';
			} else if (displayStars >= i - 0.5) {
				btn.dataset.filled = 'half';
				btn.style.color = 'var(--bc-hue-1)';
			} else {
				svg.removeAttribute('class');
				svg.setAttribute('opacity', '0.45');
				btn.dataset.filled = 'false';
			}
			btn.appendChild(svg);
		}
	};

	const scoreLbl = bar.createSpan({ cls: 'bc-mono bc-insp-star-val' });
	const restoreScoreLabel = () => {
		if (rawNum !== null) {
			scoreLbl.setText(`${fmtScore(rawNum)} / ${ratingScale}`);
			scoreLbl.style.color = '';
		} else {
			scoreLbl.setText(t('insp_click_rate'));
			scoreLbl.style.color = 'var(--bc-ink-faint)';
		}
	};

	for (let star = 1; star <= 5; star++) {
		const fullScaled = starsToScaled(star);
		const btn = starsWrap.createEl('button', {
			type: 'button',
			cls: 'bc-insp-star-btn',
			attr: {
				title: formatPreview(star, fullScaled),
				'aria-label': t('rating_aria', { value: fmtScore(fullScaled), max: ratingScale }),
			},
		});
		if (!isWritable) {
			btn.style.cursor = 'default';
		} else {
			const previewAt = (e: MouseEvent) => {
				const hoveredStars = getStarValue(btn, star, e);
				const hoveredScaled = starsToScaled(hoveredStars);
				const previewText = formatPreview(hoveredStars, hoveredScaled);
				paintStars(hoveredStars);
				btn.title = previewText;
				scoreLbl.setText(previewText);
				scoreLbl.style.color = 'var(--bc-accent)';
			};
			btn.addEventListener('mouseenter', previewAt);
			btn.addEventListener('mousemove', previewAt);
			btn.addEventListener('click', (e) => {
				e.stopPropagation();
				const clickedStars = e.detail === 0 ? star : getStarValue(btn, star, e);
				const scaledScore = starsToScaled(clickedStars);
				void writeProp(ratingField, scaledScore);
			});
		}
		starBtns.push(btn);
	}

	paintStars(currentStars);
	restoreScoreLabel();

	if (isWritable) {
		starsWrap.addEventListener('mouseleave', () => {
			paintStars(currentStars);
			restoreScoreLabel();
		});
		bar.addEventListener('contextmenu', (e) => {
			e.preventDefault();
			if (rawNum !== null) {
				void writeProp(ratingField, '');
			}
		});
	}

	if (isWritable && rawNum !== null) {
		const clearBtn = bar.createEl('button', {
			type: 'button',
			cls: 'bc-insp-star-clear',
			attr: { title: t('dp_clear'), 'aria-label': t('dp_clear') },
		});
		createIcon(clearBtn, 'x', 11);
		clearBtn.onclick = (e) => {
			e.stopPropagation();
			void writeProp(ratingField, '');
		};
	}
}
