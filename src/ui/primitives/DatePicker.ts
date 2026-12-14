import { extractDate, formatDateUTC } from '../../core/DateUtils';
import { t, tList } from '../../i18n';
import { closePopoverForHost, createAnchoredPopover } from './Popover';
import { createIcon } from './Icon';

/**
 * Zero-Win32 Editorial Archive Date Picker Popover.
 * Opens an anchored monthly mini-calendar relative to `.beacon-root`,
 * with Month/Year stepping, Today shortcut, and Clear button.
 */
export function openEditorialDatePicker(params: {
	host: HTMLElement;
	value: string;
	align?: 'left' | 'right';
	onSelect: (isoDate: string) => void;
}): { close: () => void } {
	const { host, value, align = 'right', onSelect } = params;
	if (closePopoverForHost(host)) return { close: () => {} };
	const parsed = extractDate(value);
	const now = new Date();
	const todayIso = formatDateUTC(now);

	let viewYear = parsed ? parsed.getUTCFullYear() : now.getUTCFullYear();
	let viewMonth = parsed ? parsed.getUTCMonth() + 1 : now.getUTCMonth() + 1;
	const selectedIso = parsed ? formatDateUTC(parsed) : '';

	const pop = createAnchoredPopover({
		host,
		align,
		width: '248px',
	});

	const draw = () => {
		pop.el.empty();
		const wrap = pop.el.createDiv('bc-datepicker');

		// Header: [<] Month Year [>]
		const head = wrap.createDiv('bc-dp-head');
		const prev = head.createEl('button', { type: 'button', cls: 'bc-btn bc-btn-icon' });
		createIcon(prev, 'chevron-left', 14);
		prev.style.height = '24px';
		prev.style.minHeight = '24px';
		prev.style.width = '24px';
		prev.onclick = () => {
			if (viewMonth === 1) { viewMonth = 12; viewYear--; } else viewMonth--;
			draw();
		};

		const lbl = head.createSpan({
			text: `${tList('months_short')[viewMonth - 1]} ${viewYear}`,
			cls: 'bc-mono',
		});
		lbl.style.fontSize = '12px';
		lbl.style.color = 'var(--bc-ink)';

		const next = head.createEl('button', { type: 'button', cls: 'bc-btn bc-btn-icon' });
		createIcon(next, 'chevron-right', 14);
		next.style.height = '24px';
		next.style.minHeight = '24px';
		next.style.width = '24px';
		next.onclick = () => {
			if (viewMonth === 12) { viewMonth = 1; viewYear++; } else viewMonth++;
			draw();
		};

		// Weekday labels
		const wkRow = wrap.createDiv('bc-dp-grid');
		for (const d of tList('days_short')) {
			const cell = wkRow.createDiv({ text: d.slice(0, 2), cls: 'bc-dp-wk' });
			cell.setAttribute('aria-hidden', 'true');
		}

		// Day buttons
		const daysInMonth = new Date(Date.UTC(viewYear, viewMonth, 0)).getUTCDate();
		const firstWeekday = (new Date(Date.UTC(viewYear, viewMonth - 1, 1)).getUTCDay() + 6) % 7;

		const dayGrid = wrap.createDiv('bc-dp-grid');
		for (let i = 0; i < firstWeekday; i++) {
			dayGrid.createDiv('bc-dp-pad');
		}
		for (let d = 1; d <= daysInMonth; d++) {
			const iso = `${viewYear}-${String(viewMonth).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
			const btn = dayGrid.createEl('button', {
				type: 'button',
				text: String(d),
				cls: 'bc-dp-day',
			});
			if (iso === selectedIso) btn.dataset.selected = 'true';
			if (iso === todayIso) btn.dataset.today = 'true';
			btn.onclick = () => {
				pop.close();
				onSelect(iso);
			};
		}

		// Footer: Today + Clear
		const foot = wrap.createDiv('bc-dp-foot');
		const todayBtn = foot.createEl('button', {
			type: 'button',
			text: t('cal_today'),
			cls: 'bc-btn bc-mono',
		});
		todayBtn.style.height = '24px';
		todayBtn.style.minHeight = '24px';
		todayBtn.style.fontSize = '11px';
		todayBtn.onclick = () => {
			pop.close();
			onSelect(todayIso);
		};

		const clearBtn = foot.createEl('button', {
			type: 'button',
			text: t('dp_clear'),
			cls: 'bc-btn bc-btn-ghost bc-mono',
		});
		clearBtn.style.height = '24px';
		clearBtn.style.minHeight = '24px';
		clearBtn.style.fontSize = '11px';
		clearBtn.onclick = () => {
			pop.close();
			onSelect('');
		};
	};

	draw();
	return { close: pop.close };
}
