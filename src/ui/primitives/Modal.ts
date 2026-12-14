import { closeAllPopovers } from './Popover';

/**
 * Attaches an Escape key listener on `overlay.ownerDocument` for an in-studio modal.
 * - Ignores Escape when a `.bc-popover` is currently open (Popover handles its own Escape first).
 * - Only closes the topmost `.bc-modal-overlay` if multiple modals are open.
 * - Stops event propagation, closes any open popovers, invokes `onClose()`, and returns an idempotent cleanup function.
 */
export function attachModalEscape(overlay: HTMLElement, onClose: () => void): () => void {
	const doc = overlay.ownerDocument;
	let active = true;

	const cleanup = () => {
		if (!active) return;
		active = false;
		doc.removeEventListener('keydown', handler);
	};

	const handler = (e: KeyboardEvent) => {
		if (!active || e.key !== 'Escape') return;
		if (!overlay.isConnected) {
			cleanup();
			return;
		}
		if (doc.querySelector('.bc-popover')) return;
		const overlays = doc.querySelectorAll('.bc-modal-overlay');
		if (overlays.length > 1 && overlays[overlays.length - 1] !== overlay) return;
		e.stopImmediatePropagation();
		e.preventDefault();
		cleanup();
		closeAllPopovers();
		onClose();
	};

	doc.addEventListener('keydown', handler);
	return cleanup;
}
