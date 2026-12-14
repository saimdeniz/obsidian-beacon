/**
 * Renders inline monospace property-switcher tabs inside a widget's 26px header
 * (e.g. `releaseDate · startDate · endDate` inside a single Heatmap cell).
 */
export function renderWidgetFieldTabs(params: {
	header: HTMLElement;
	fields: string[];
	activeField: string;
	onSelect: (field: string) => void;
}): void {
	const { header, fields, activeField, onSelect } = params;
	const row = header.createDiv('bc-cell-field-tabs');

	let current = activeField;
	const btns: { f: string; el: HTMLButtonElement }[] = [];

	for (const f of fields) {
		const b = row.createEl('button', {
			type: 'button',
			text: f,
			cls: 'bc-cell-field-tab',
		});
		b.dataset.active = String(f === current);
		btns.push({ f, el: b });
		b.onclick = (e) => {
			e.stopPropagation();
			if (f === current) return;
			current = f;
			for (const item of btns) item.el.dataset.active = String(item.f === current);
			onSelect(f);
		};
	}
}
