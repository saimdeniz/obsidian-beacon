export interface ListDragReorderOptions {
	el: HTMLElement;
	container: HTMLElement;
	id: string;
	getDraggedId: () => string | null;
	setDraggedId: (id: string | null) => void;
	targetClass?: string;
	draggingClass?: string;
	onReorder: (fromId: string, toId: string) => void | Promise<void>;
}

/**
 * Attaches HTML5 drag-and-drop reorder listeners to a card/list item element.
 */
export function attachListDragReorder(opts: ListDragReorderOptions): void {
	const {
		el,
		container,
		id,
		getDraggedId,
		setDraggedId,
		targetClass = 'bc-drag-target',
		draggingClass = 'bc-dragging',
		onReorder,
	} = opts;

	el.draggable = true;

	el.addEventListener('dragstart', (e: DragEvent) => {
		setDraggedId(id);
		el.classList.add(draggingClass);
		if (e.dataTransfer) {
			e.dataTransfer.effectAllowed = 'move';
			e.dataTransfer.setData('text/plain', id);
		}
	});

	el.addEventListener('dragend', () => {
		setDraggedId(null);
		el.classList.remove(draggingClass);
		container.querySelectorAll(`.${targetClass}`).forEach(node => node.classList.remove(targetClass));
	});

	el.addEventListener('dragover', (e: DragEvent) => {
		const dragged = getDraggedId();
		if (!dragged || dragged === id) return;
		e.preventDefault();
		if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
		el.classList.add(targetClass);
	});

	el.addEventListener('dragleave', () => {
		el.classList.remove(targetClass);
	});

	el.addEventListener('drop', async (e: DragEvent) => {
		e.preventDefault();
		el.classList.remove(targetClass);
		const src = getDraggedId() || e.dataTransfer?.getData('text/plain') || null;
		setDraggedId(null);
		if (src && src !== id) {
			await onReorder(src, id);
		}
	});
}
