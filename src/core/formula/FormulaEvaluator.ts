import { daysBetweenInclusive, extractDate, toNumber } from '../DateUtils';
import type { CmpOp, CompiledExpr } from './FormulaCompiler';

export interface FormulaEvalOptions {
	resolveLookup?: (linkValue: unknown, targetProp: string) => unknown;
}

function getTodayUTCDate(): Date {
	const now = new Date();
	return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}

function getTodayEpochDays(): number {
	return Math.floor(getTodayUTCDate().getTime() / 86400000);
}

export function getRawField(
	fields: Record<string, unknown>,
	fileFields: Record<string, unknown> | undefined,
	key: string,
): unknown {
	if (fileFields && Object.prototype.hasOwnProperty.call(fileFields, key)) {
		return fileFields[key];
	}
	if (Object.prototype.hasOwnProperty.call(fields, key)) {
		return fields[key];
	}
	return undefined;
}

export function hasRawField(
	fields: Record<string, unknown>,
	fileFields: Record<string, unknown> | undefined,
	key: string,
): boolean {
	return (
		(fileFields !== undefined && Object.prototype.hasOwnProperty.call(fileFields, key))
		|| Object.prototype.hasOwnProperty.call(fields, key)
	);
}

function evalLookupRaw(
	node: Extract<CompiledExpr, { kind: 'fn' }>,
	fields: Record<string, unknown>,
	fileFields: Record<string, unknown> | undefined,
	options: FormulaEvalOptions | undefined,
): unknown {
	const resolver = options?.resolveLookup;
	if (!resolver || node.args.length < 2) return null;

	const linkArg = node.args[0];
	let linkVal: unknown;
	if (linkArg.kind === 'ident') {
		linkVal = getRawField(fields, fileFields, linkArg.name);
	} else if (linkArg.kind === 'str') {
		linkVal = linkArg.value;
	} else if (linkArg.kind === 'fn' && linkArg.name === 'lookup') {
		linkVal = evalLookupRaw(linkArg, fields, fileFields, options);
	} else {
		linkVal = evalCompiledExpr(linkArg, fields, fileFields, 1, options);
	}

	const propArg = node.args[1];
	let rawProp: unknown;
	if (propArg.kind === 'str') {
		rawProp = propArg.value;
	} else if (propArg.kind === 'ident') {
		if (hasRawField(fields, fileFields, propArg.name)) {
			const fieldVal = getRawField(fields, fileFields, propArg.name);
			rawProp = typeof fieldVal === 'string' && fieldVal.trim() ? fieldVal : propArg.name;
		} else {
			rawProp = propArg.name;
		}
	} else if (propArg.kind === 'fn' && propArg.name === 'lookup') {
		rawProp = evalLookupRaw(propArg, fields, fileFields, options);
	} else {
		rawProp = undefined;
	}

	const propName = typeof rawProp === 'string' ? rawProp.trim() : '';
	if (!propName) return null;

	try {
		const resolved = resolver(linkVal, propName);
		return resolved === undefined ? null : resolved;
	} catch {
		return null;
	}
}

function resolveComparisonString(
	node: CompiledExpr,
	fields: Record<string, unknown>,
	fileFields: Record<string, unknown> | undefined,
	options?: FormulaEvalOptions,
): string {
	if (node.kind === 'str') return node.value;
	if (node.kind === 'ident') {
		const raw = getRawField(fields, fileFields, node.name);
		if (raw === null || raw === undefined) return '';
		return String(raw);
	}
	if (node.kind === 'fn' && node.name === 'lookup') {
		const raw = evalLookupRaw(node, fields, fileFields, options);
		if (raw === null || raw === undefined) return '';
		return String(raw);
	}
	return String(evalCompiledExpr(node, fields, fileFields, 1, options));
}

function evalCompare(
	op: CmpOp,
	leftNode: CompiledExpr,
	rightNode: CompiledExpr,
	fields: Record<string, unknown>,
	fileFields: Record<string, unknown> | undefined,
	options?: FormulaEvalOptions,
): boolean {
	if (op === '==' || op === '!=') {
		if (leftNode.kind === 'str' || rightNode.kind === 'str') {
			const ls = resolveComparisonString(leftNode, fields, fileFields, options);
			const rs = resolveComparisonString(rightNode, fields, fileFields, options);
			return op === '==' ? ls === rs : ls !== rs;
		}
		if (
			(leftNode.kind === 'fn' && leftNode.name === 'lookup')
			|| (rightNode.kind === 'fn' && rightNode.name === 'lookup')
		) {
			const lRaw = leftNode.kind === 'fn' && leftNode.name === 'lookup'
				? evalLookupRaw(leftNode, fields, fileFields, options)
				: undefined;
			const rRaw = rightNode.kind === 'fn' && rightNode.name === 'lookup'
				? evalLookupRaw(rightNode, fields, fileFields, options)
				: undefined;
			const isNonNumericStr = (v: unknown) => typeof v === 'string' && v.trim() !== '' && isNaN(toNumber(v, NaN));
			if (isNonNumericStr(lRaw) || isNonNumericStr(rRaw)) {
				const ls = resolveComparisonString(leftNode, fields, fileFields, options);
				const rs = resolveComparisonString(rightNode, fields, fileFields, options);
				return op === '==' ? ls === rs : ls !== rs;
			}
		}
	}

	const evalSide = (n: CompiledExpr): number => {
		if (n.kind === 'ident') {
			if (hasRawField(fields, fileFields, n.name)) {
				const raw = getRawField(fields, fileFields, n.name);
				if (typeof raw === 'boolean') return raw ? 1 : 0;
			} else if (n.name === 'true') {
				return 1;
			} else if (n.name === 'false') {
				return 0;
			}
		}
		if (n.kind === 'fn' && n.name === 'lookup') {
			const raw = evalLookupRaw(n, fields, fileFields, options);
			if (typeof raw === 'boolean') return raw ? 1 : 0;
			if (raw === null || raw === undefined) return 0;
			const num = toNumber(raw, NaN);
			return isNaN(num) ? 0 : num;
		}
		return evalCompiledExpr(n, fields, fileFields, 1, options);
	};

	const left = evalSide(leftNode);
	const right = evalSide(rightNode);
	switch (op) {
		case '==': return left === right;
		case '!=': return left !== right;
		case '>=': return left >= right;
		case '<=': return left <= right;
		case '>':  return left > right;
		case '<':  return left < right;
	}
}

function evalCondition(
	node: CompiledExpr,
	fields: Record<string, unknown>,
	fileFields: Record<string, unknown> | undefined,
	options?: FormulaEvalOptions,
): boolean {
	if (node.kind === 'cmp') {
		return evalCompare(node.op, node.left, node.right, fields, fileFields, options);
	}
	if (node.kind === 'ident') {
		if (hasRawField(fields, fileFields, node.name)) {
			const raw = getRawField(fields, fileFields, node.name);
			if (typeof raw === 'boolean') return raw;
		} else if (node.name === 'true') {
			return true;
		} else if (node.name === 'false') {
			return false;
		}
	}
	if (node.kind === 'fn' && node.name === 'lookup') {
		const raw = evalLookupRaw(node, fields, fileFields, options);
		if (raw === null || raw === undefined || raw === false || raw === '') return false;
		if (raw === true) return true;
		const num = toNumber(raw, NaN);
		if (Number.isFinite(num)) return num !== 0;
		return typeof raw === 'string' ? raw.trim().length > 0 : Boolean(raw);
	}
	const v = evalCompiledExpr(node, fields, fileFields, 1, options);
	return v !== 0 && Number.isFinite(v);
}

function evalCoalesceArg(
	node: CompiledExpr,
	fields: Record<string, unknown>,
	fileFields: Record<string, unknown> | undefined,
	scale: number,
	options?: FormulaEvalOptions,
): number | null {
	switch (node.kind) {
		case 'num':
			return Number.isFinite(node.value) ? node.value : null;
		case 'str': {
			const n = toNumber(node.value, NaN);
			return Number.isFinite(n) ? n : null;
		}
		case 'ident': {
			const raw = getRawField(fields, fileFields, node.name);
			if (raw === null || raw === undefined || raw === '') return null;
			const num = toNumber(raw, NaN);
			if (!Number.isFinite(num)) return null;
			return scale < 1 ? num * scale : num;
		}
		case 'days': {
			const d1 = node.startIsToday
				? getTodayUTCDate()
				: extractDate(getRawField(fields, fileFields, node.startKey));
			const d2 = node.endIsToday
				? getTodayUTCDate()
				: extractDate(getRawField(fields, fileFields, node.endKey));
			if (!d1 || !d2) return null;
			return daysBetweenInclusive(d1, d2);
		}
		case 'fn': {
			if (node.name === 'lookup') {
				const raw = evalLookupRaw(node, fields, fileFields, options);
				if (raw === null || raw === undefined || raw === '') return null;
				const num = toNumber(raw, NaN);
				if (!Number.isFinite(num)) return null;
				return scale < 1 ? num * scale : num;
			}
			if (node.name === 'coalesce') {
				for (let i = 0; i < node.args.length; i++) {
					const v = evalCoalesceArg(node.args[i], fields, fileFields, scale, options);
					if (v !== null) return v;
				}
				return null;
			}
			if (node.name === 'if') {
				const branch = evalCondition(node.args[0], fields, fileFields, options)
					? node.args[1]
					: node.args[2];
				return evalCoalesceArg(branch, fields, fileFields, scale, options);
			}
			const v = evalCompiledExpr(node, fields, fileFields, scale, options);
			return Number.isFinite(v) ? v : null;
		}
		default: {
			const v = evalCompiledExpr(node, fields, fileFields, scale, options);
			return Number.isFinite(v) ? v : null;
		}
	}
}

export function evalCompiledExpr(
	node: CompiledExpr,
	fields: Record<string, unknown>,
	fileFields: Record<string, unknown> | undefined,
	scale: number,
	options?: FormulaEvalOptions,
): number {
	switch (node.kind) {
		case 'num':
			return node.value;
		case 'str':
			return toNumber(node.value, 0);
		case 'ident': {
			const raw = getRawField(fields, fileFields, node.name);
			if (raw === undefined) return 0;
			const num = toNumber(raw, NaN);
			if (isNaN(num)) return 0;
			return scale < 1 ? num * scale : num;
		}
		case 'today':
			return getTodayEpochDays();
		case 'days': {
			const d1 = node.startIsToday
				? getTodayUTCDate()
				: extractDate(getRawField(fields, fileFields, node.startKey));
			const d2 = node.endIsToday
				? getTodayUTCDate()
				: extractDate(getRawField(fields, fileFields, node.endKey));
			if (!d1 || !d2) return 0;
			return daysBetweenInclusive(d1, d2);
		}
		case 'neg':
			return -evalCompiledExpr(node.arg, fields, fileFields, scale, options);
		case 'bin': {
			const left = evalCompiledExpr(node.left, fields, fileFields, scale, options);
			const right = evalCompiledExpr(node.right, fields, fileFields, scale, options);
			switch (node.op) {
				case '+': return left + right;
				case '-': return left - right;
				case '*': return left * right;
				case '/': return right === 0 ? 0 : left / right;
			}
		}
		case 'cmp':
			return evalCompare(node.op, node.left, node.right, fields, fileFields, options) ? 1 : 0;
		case 'fn': {
			switch (node.name) {
				case 'abs':   return Math.abs(evalCompiledExpr(node.args[0], fields, fileFields, scale, options));
				case 'round': return Math.round(evalCompiledExpr(node.args[0], fields, fileFields, scale, options));
				case 'floor': return Math.floor(evalCompiledExpr(node.args[0], fields, fileFields, scale, options));
				case 'ceil':  return Math.ceil(evalCompiledExpr(node.args[0], fields, fileFields, scale, options));
				case 'today': return getTodayEpochDays();
				case 'lookup': {
					const raw = evalLookupRaw(node, fields, fileFields, options);
					if (raw === null || raw === undefined) return 0;
					if (typeof raw === 'boolean') return raw ? 1 : 0;
					const num = toNumber(raw, NaN);
					if (isNaN(num)) return 0;
					return scale < 1 ? num * scale : num;
				}
				case 'len': {
					const arg = node.args[0];
					if (arg.kind === 'ident') {
						const raw = getRawField(fields, fileFields, arg.name);
						if (raw === null || raw === undefined) return 0;
						if (Array.isArray(raw)) return raw.length;
						if (typeof raw === 'string') return raw.length;
						return 0;
					}
					if (arg.kind === 'fn' && arg.name === 'lookup') {
						const raw = evalLookupRaw(arg, fields, fileFields, options);
						if (raw === null || raw === undefined) return 0;
						if (Array.isArray(raw)) return raw.length;
						if (typeof raw === 'string') return raw.length;
						return 0;
					}
					if (arg.kind === 'str') return arg.value.length;
					return 0;
				}
				case 'coalesce': {
					for (let i = 0; i < node.args.length; i++) {
						const v = evalCoalesceArg(node.args[i], fields, fileFields, scale, options);
						if (v !== null) return v;
					}
					return 0;
				}
				case 'if': {
					return evalCondition(node.args[0], fields, fileFields, options)
						? evalCompiledExpr(node.args[1], fields, fileFields, scale, options)
						: evalCompiledExpr(node.args[2], fields, fileFields, scale, options);
				}
				case 'min': {
					let m = evalCompiledExpr(node.args[0], fields, fileFields, scale, options);
					if (isNaN(m)) return NaN;
					for (let i = 1; i < node.args.length; i++) {
						const v = evalCompiledExpr(node.args[i], fields, fileFields, scale, options);
						if (isNaN(v)) return NaN;
						if (v < m) m = v;
					}
					return m;
				}
				case 'max': {
					let m = evalCompiledExpr(node.args[0], fields, fileFields, scale, options);
					if (isNaN(m)) return NaN;
					for (let i = 1; i < node.args.length; i++) {
						const v = evalCompiledExpr(node.args[i], fields, fileFields, scale, options);
						if (isNaN(v)) return NaN;
						if (v > m) m = v;
					}
					return m;
				}
			}
		}
	}
}

export function evalFormulaResult(
	node: CompiledExpr,
	fields: Record<string, unknown>,
	fileFields: Record<string, unknown> | undefined,
	scale: number,
	options?: FormulaEvalOptions,
): unknown {
	if (node.kind === 'str') return node.value;
	if (node.kind === 'fn') {
		if (node.name === 'lookup') {
			return evalLookupRaw(node, fields, fileFields, options);
		}
		if (node.name === 'if') {
			const branch = evalCondition(node.args[0], fields, fileFields, options)
				? node.args[1]
				: node.args[2];
			return evalFormulaResult(branch, fields, fileFields, scale, options);
		}
		if (node.name === 'coalesce') {
			const hasLookupOrStr = node.args.some(
				a => a.kind === 'str' || (a.kind === 'fn' && a.name === 'lookup'),
			);
			if (hasLookupOrStr) {
				for (let i = 0; i < node.args.length; i++) {
					const arg = node.args[i];
					if (arg.kind === 'str') {
						if (arg.value !== '') return arg.value;
					} else if (arg.kind === 'fn' && arg.name === 'lookup') {
						const raw = evalLookupRaw(arg, fields, fileFields, options);
						if (raw !== null && raw !== undefined && raw !== '') return raw;
					} else if (arg.kind === 'ident') {
						const raw = getRawField(fields, fileFields, arg.name);
						if (raw !== null && raw !== undefined && raw !== '') return raw;
					} else {
						const v = evalCoalesceArg(arg, fields, fileFields, scale, options);
						if (v !== null) return Math.round(v * 100) / 100;
					}
				}
				return null;
			}
		}
	}
	const result = evalCompiledExpr(node, fields, fileFields, scale, options);
	return isFinite(result) ? Math.round(result * 100) / 100 : 0;
}
