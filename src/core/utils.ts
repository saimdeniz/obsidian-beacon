/**
 * Generates a short collision-resistant identifier with an optional prefix.
 */
export function uid(prefix = 'id'): string {
	return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Clamps a numeric value `n` to the inclusive range `[min, max]`.
 */
export function clamp(n: number, min: number, max: number): number {
	if (min > max) return Math.min(min, Math.max(max, n));
	return Math.min(max, Math.max(min, n));
}

/**
 * Returns `true` when focus currently rests inside a text-editable form control
 * (`INPUT`, `TEXTAREA`, `SELECT`, or `contenteditable`) in `doc` (or the active document).
 */
export function isEditableFocused(doc?: Document): boolean {
	const targetDoc = doc
		?? (typeof activeDocument !== 'undefined' ? activeDocument : undefined)
		?? (typeof document !== 'undefined' ? document : undefined);
	const ae = targetDoc?.activeElement as HTMLElement | null | undefined;
	if (!ae) return false;
	const tag = ae.tagName;
	if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
	if (ae.isContentEditable) return true;
	const ce = ae.getAttribute?.('contenteditable');
	return ce === '' || ce === 'true';
}

/**
 * Maps a non-negative count against a maximum into a 5-step heatmap intensity bucket (`0..4`).
 */
export function heatmapLevelFor(count: number, max: number): number {
	if (!Number.isFinite(count) || count <= 0) return 0;
	const effMax = Math.max(Number.isFinite(max) ? max : 1, 1);
	const ratio = count / effMax;
	if (ratio <= 0.25) return 1;
	if (ratio <= 0.50) return 2;
	if (ratio <= 0.75) return 3;
	return 4;
}
