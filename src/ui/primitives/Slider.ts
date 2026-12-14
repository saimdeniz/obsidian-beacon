export function createEditorialSlider(params: {
	parent: HTMLElement;
	label: string;
	value: number;
	min: number;
	max: number;
	step?: number;
	formatValue?: (val: number) => string;
	onInput?: (val: number) => void;
	onChange: (val: number) => void | Promise<void>;
}): HTMLElement {
	const { parent, label, value, min, max, step = 1, formatValue, onInput, onChange } = params;
	const wrap = parent.createDiv('bc-slider-wrap');
	const head = wrap.createDiv('bc-slider-head');
	const lbl = head.createSpan({ text: label });
	lbl.classList.add('bc-s-150');
	const valEl = head.createSpan({
		text: formatValue ? formatValue(value) : String(value),
		cls: 'bc-mono',
	});

	const input = wrap.createEl('input', {
		type: 'range',
		cls: 'bc-range',
		attr: {
			min: String(min),
			max: String(max),
			step: String(step),
			value: String(value),
		},
	});

	input.addEventListener('input', () => {
		const n = Number(input.value);
		valEl.setText(formatValue ? formatValue(n) : String(n));
		onInput?.(n);
	});
	input.addEventListener('change', () => {
		void onChange(Number(input.value));
	});

	return wrap;
}
