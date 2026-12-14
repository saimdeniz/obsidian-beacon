import type { PropertyDescriptor, SpaceConfig, VaultRecord } from '../types';
import { FormulaEngine } from '../core/FormulaEngine';
import { createEditorialModal } from './primitives/ModalShell';
import { t } from '../i18n';

/**
 * In-studio Editorial modal for creating a reusable `formula.<name>` property on a Space.
 */
export function openFormulaModal(params: {
	studioRoot: HTMLElement;
	space: SpaceConfig;
	schema: PropertyDescriptor[];
	sampleRecord?: VaultRecord;
	initialName?: string;
	initialExpr?: string;
	onSave: (name: string, expression: string) => Promise<void>;
}): void {
	const { studioRoot, schema, sampleRecord, initialName, initialExpr, onSave } = params;
	const isEditing = Boolean(initialName);
	const modal = createEditorialModal({
		studioRoot,
		maxWidth: '460px',
		title: isEditing ? t('fm_edit_title') : t('fm_title'),
		titleFontSize: '16px',
	});
	const { box, close } = modal;

	let focusRaf: number | null = null;
	modal.onDispose(() => {
		if (focusRaf !== null) {
			window.cancelAnimationFrame(focusRaf);
			focusRaf = null;
		}
	});

	const body = box.createDiv();
	body.classList.add('bc-s-42');

	// Formula Name
	const nameWrap = body.createDiv();
	const nLbl = nameWrap.createDiv({ text: t('fm_name'), cls: 'bc-mono' });
	nLbl.classList.add('bc-s-46');
	const nameInput = nameWrap.createEl('input', {
		type: 'text',
		cls: 'bc-input bc-mono',
		placeholder: t('fm_name_placeholder'),
		value: initialName ?? '',
	});
	nameInput.classList.add('bc-w-full');

	// Expression
	const exprWrap = body.createDiv();
	const eLbl = exprWrap.createDiv({ text: t('fm_expr'), cls: 'bc-mono' });
	eLbl.classList.add('bc-s-46');
	const exprInput = exprWrap.createEl('input', {
		type: 'text',
		cls: 'bc-input bc-mono',
		placeholder: t('wb_formula_placeholder'),
		value: initialExpr ?? '',
	});
	exprInput.classList.add('bc-w-full');

	const funcsHint = exprWrap.createDiv({ text: t('fm_funcs_hint'), cls: 'bc-mono' });
	funcsHint.classList.add('bc-s-81');

	// Clickable variable chips from schema properties (numeric/date prioritized, then list/text for len/if)
	const varChips = exprWrap.createDiv('bc-schema-chips');
	varChips.classList.add('bc-s-82');
	const usable = [
		...schema.filter(p => p.kind === 'note' && (p.type === 'number' || p.type === 'date')),
		...schema.filter(p => p.kind === 'note' && (p.type === 'list' || p.type === 'text')),
	];
	for (const prop of usable.slice(0, 14)) {
		const chip = varChips.createEl('button', {
			type: 'button',
			text: prop.key,
			cls: 'bc-btn bc-mono',
		});
		chip.classList.add('bc-s-84');
		chip.onclick = () => {
			const start = exprInput.selectionStart ?? exprInput.value.length;
			const end = exprInput.selectionEnd ?? exprInput.value.length;
			exprInput.value = exprInput.value.slice(0, start) + prop.key + exprInput.value.slice(end);
			exprInput.focus();
			updateStatus();
		};
	}

	const statusEl = exprWrap.createDiv('bc-mono');
	statusEl.classList.add('bc-s-83');

	const updateStatus = () => {
		const raw = exprInput.value.trim();
		if (!raw) {
			statusEl.setText('');
			return;
		}
		const check = FormulaEngine.validateSyntax(raw);
		if (!check.valid) {
			statusEl.classList.add('bc-s-85');
			statusEl.setText(`× ${t('fm_invalid')}: ${check.error ?? ''}`);
		} else {
			statusEl.classList.add('bc-s-24');
			const preview = sampleRecord ? FormulaEngine.evaluateSafe(raw, sampleRecord) : null;
			statusEl.setText(preview !== null ? `✓ ${t('fm_valid')} · ${preview}` : `✓ ${t('fm_valid')}`);
		}
	};

	exprInput.addEventListener('input', updateStatus);
	if (initialExpr) updateStatus();

	// Footer actions
	const foot = body.createDiv();
	foot.classList.add('bc-s-51');

	const cancelBtn = foot.createEl('button', { type: 'button', text: t('cancel'), cls: 'bc-btn' });
	cancelBtn.onclick = close;

	const saveBtn = foot.createEl('button', {
		type: 'button',
		text: isEditing ? t('wb_save_update') : t('fm_create'),
		cls: 'bc-btn bc-btn-accent',
	});
	let submitting = false;
	const submit = async () => {
		if (submitting) return;
		const cleanName = nameInput.value.trim().replace(/[^a-zA-Z0-9_]/g, '');
		const expr = exprInput.value.trim();
		if (!cleanName || !FormulaEngine.validateSyntax(expr).valid) {
			updateStatus();
			return;
		}
		submitting = true;
		saveBtn.disabled = true;
		try {
			await onSave(cleanName, expr);
			close();
		} finally {
			submitting = false;
			saveBtn.disabled = false;
		}
	};
	saveBtn.onclick = submit;

	nameInput.addEventListener('keydown', (e) => {
		if (e.key === 'Enter') {
			e.preventDefault();
			if (!exprInput.value.trim()) {
				exprInput.focus();
			} else {
				void submit();
			}
		}
	});
	exprInput.addEventListener('keydown', (e) => {
		if (e.key === 'Enter') {
			e.preventDefault();
			void submit();
		}
	});

	focusRaf = window.requestAnimationFrame(() => {
		focusRaf = null;
		const focusTarget = isEditing ? exprInput : nameInput;
		if (focusTarget.isConnected) focusTarget.focus();
	});
}
