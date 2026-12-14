import type { SpaceConfig, VaultRecord } from '../types';
import { toFiniteNumber, toNumber } from './DateUtils';
import { FormulaEngine } from './FormulaEngine';
import { t } from '../i18n';

export interface SpaceRatingConfig {
	field: string | undefined;
	scale: number;
}

/** Resolves a Space's configured rating field and scale (defaults to 10). */
export function getSpaceRatingConfig(space: SpaceConfig): SpaceRatingConfig {
	const rawScale = space.features.diaryRatingScale;
	const scale = typeof rawScale === 'number' && Number.isFinite(rawScale) && rawScale > 0 ? rawScale : 10;
	return {
		field: space.features.diaryRatingField || undefined,
		scale,
	};
}

export interface RecordRating {
	raw: number;
	stars: number;
	scale: number;
}

/** Extracts a record's numeric rating & 5-star normalized score for a Space, or null if unrated. */
export function extractRecordRating(rec: VaultRecord, space: SpaceConfig): RecordRating | null {
	const { field, scale } = getSpaceRatingConfig(space);
	if (!field) return null;
	const rawVal = FormulaEngine.getRecordValue(rec, field, space.formulas);
	const raw = toFiniteNumber(rawVal);
	if (raw === null) return null;
	const stars = normalizeToFiveStars(raw, scale);
	if (stars === null) return null;
	return { raw, stars, scale };
}

/**
 * Normalizes any numeric score (0..5, 0..10, 0..100, or custom max scale)
 * onto a universal 0..5 star scale rounded to 0.5-star increments.
 */
export function normalizeToFiveStars(raw: unknown, maxScale = 10): number | null {
	const n = toNumber(raw);
	if (n === null || !Number.isFinite(n) || maxScale <= 0) return null;
	if (n <= 0) return 0;
	const clamped = Math.max(0, Math.min(5, (n / maxScale) * 5));
	return Math.round(clamped * 2) / 2;
}

let halfStarUidCounter = 0;

/**
 * Renders a crisp 5-star SVG cluster supporting full, half, and empty stars,
 * with hover tooltip preserving the user's exact raw numeric score & scale.
 */
export function appendStarRating(
	parent: HTMLElement,
	raw: unknown,
	maxScale = 10,
	size = 12,
): HTMLElement {
	const stars = normalizeToFiveStars(raw, maxScale);
	const rawNum = toNumber(raw);
	const wrap = document.createElement('span');
	wrap.className = 'bc-stars';

	if (stars === null || rawNum === null) {
		wrap.className = 'bc-stars bc-stars-none bc-mono';
		wrap.textContent = '—';
		parent.appendChild(wrap);
		return wrap;
	}

	const rawFmt = Number.isInteger(rawNum) ? String(rawNum) : rawNum.toFixed(1);
	wrap.title = `${rawFmt} / ${maxScale} (${stars}★)`;
	wrap.setAttribute('aria-label', t('rating_aria', { value: rawFmt, max: maxScale }));

	const NS = 'http://www.w3.org/2000/svg';
	const starPoints = '12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2';

	for (let i = 1; i <= 5; i++) {
		const svg = document.createElementNS(NS, 'svg');
		svg.setAttribute('width', String(size));
		svg.setAttribute('height', String(size));
		svg.setAttribute('viewBox', '0 0 24 24');
		svg.setAttribute('stroke', 'currentColor');
		svg.setAttribute('stroke-width', '1.7');
		svg.setAttribute('stroke-linecap', 'round');
		svg.setAttribute('stroke-linejoin', 'round');

		if (stars >= i) {
			svg.setAttribute('fill', 'currentColor');
			const poly = document.createElementNS(NS, 'polygon');
			poly.setAttribute('points', starPoints);
			svg.appendChild(poly);
		} else if (stars >= i - 0.5) {
			const uid = `bc-hs-${++halfStarUidCounter}`;
			const defs = document.createElementNS(NS, 'defs');
			const clip = document.createElementNS(NS, 'clipPath');
			clip.setAttribute('id', uid);
			const rect = document.createElementNS(NS, 'rect');
			rect.setAttribute('x', '0');
			rect.setAttribute('y', '0');
			rect.setAttribute('width', '12');
			rect.setAttribute('height', '24');
			clip.appendChild(rect);
			defs.appendChild(clip);
			svg.appendChild(defs);

			const outline = document.createElementNS(NS, 'polygon');
			outline.setAttribute('points', starPoints);
			outline.setAttribute('fill', 'none');
			outline.setAttribute('opacity', '0.32');
			svg.appendChild(outline);

			const half = document.createElementNS(NS, 'polygon');
			half.setAttribute('points', starPoints);
			half.setAttribute('fill', 'currentColor');
			half.setAttribute('clip-path', `url(#${uid})`);
			svg.appendChild(half);
		} else {
			svg.setAttribute('class', 'bc-star-empty');
			svg.setAttribute('fill', 'none');
			const poly = document.createElementNS(NS, 'polygon');
			poly.setAttribute('points', starPoints);
			svg.appendChild(poly);
		}

		wrap.appendChild(svg);
	}

	parent.appendChild(wrap);
	return wrap;
}
