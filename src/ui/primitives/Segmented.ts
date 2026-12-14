import { createIcon } from './Icon';

export interface SegmentedOption<T extends string = string> {
	value: T;
	label: string;
	icon?: string;
	minWidth?: string;
}

export function createEditorialSegmented<T extends string>(params: {
	parent: HTMLElement;
	options: SegmentedOption<T>[];
	value: T;
	fullWidth?: boolean;
	onChange: (value: T) => void | Promise<void>;
}): HTMLElement {
	const { parent, options, value, fullWidth = false, onChange } = params;
	const wrap = parent.createDiv({
		cls: `bc-seg ${fullWidth ? 'bc-seg-full' : ''}`,
	});

	let current = value;
	const buttons: { val: T; el: HTMLButtonElement }[] = [];

	for (const opt of options) {
		const btn = wrap.createEl('button', {
			type: 'button',
			cls: 'bc-seg-item',
		});
		if (opt.icon) {
			createIcon(btn, opt.icon, 13);
			btn.createSpan({ text: opt.label });
		} else {
			btn.setText(opt.label);
		}
		btn.dataset.active = String(opt.value === current);
		if (opt.minWidth) btn.style.minWidth = opt.minWidth;
		buttons.push({ val: opt.value, el: btn });

		btn.addEventListener('click', (e) => {
			e.stopPropagation();
			if (opt.value === current) return;
			current = opt.value;
			for (const b of buttons) {
				b.el.dataset.active = String(b.val === current);
			}
			void onChange(opt.value);
		});
	}

	return wrap;
}
