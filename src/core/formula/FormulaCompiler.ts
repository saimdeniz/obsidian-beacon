export const MAX_EXPR_LENGTH = 1024;
const MAX_RECURSION_DEPTH = 64;

const MATH_FN_RE = /^(?:Math\.)?(?:abs|min|max|round|floor|ceil)$/;
const BUILTIN_FN_RE = /^(?:today|len|coalesce|if|lookup)$/;
const TODAY_CALL_RE = /^today\s*\(\s*\)$/;
const WS_RE = /\s+/y;
const WS_CHAR_RE = /\s/;
const NUM_RE = /(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/y;
const IDENT_RE = /[\p{L}_][\p{L}\p{N}_.]*/uy;
const IDENT_CHAR_RE = /[\p{L}\p{N}_.]/u;
const DAYS_ARGS_RE = /\(\s*(today\s*\(\s*\)|[\p{L}\p{N}_.-]+)\s*,\s*(today\s*\(\s*\)|[\p{L}\p{N}_.-]+)\s*\)/uy;

export type MathFnName = 'abs' | 'min' | 'max' | 'round' | 'floor' | 'ceil';
export type FormulaFnName = MathFnName | 'today' | 'len' | 'coalesce' | 'if' | 'lookup';
export type CmpOp = '==' | '!=' | '>=' | '<=' | '>' | '<';

export type MathToken =
	| { kind: 'number'; value: number; start: number; end: number }
	| { kind: 'str'; value: string; start: number; end: number }
	| { kind: 'func'; name: FormulaFnName; start: number; end: number }
	| { kind: 'days'; startKey: string; endKey: string; startIsToday: boolean; endIsToday: boolean; start: number; end: number }
	| { kind: 'ident'; name: string; start: number; end: number }
	| { kind: 'cmp'; value: CmpOp; start: number; end: number }
	| { kind: 'op'; value: '+' | '-' | '*' | '/' | '(' | ')' | ','; start: number; end: number };

export type CompiledExpr =
	| { kind: 'num'; value: number }
	| { kind: 'str'; value: string }
	| { kind: 'ident'; name: string }
	| { kind: 'today' }
	| { kind: 'days'; startKey: string; endKey: string; startIsToday?: boolean; endIsToday?: boolean }
	| { kind: 'neg'; arg: CompiledExpr }
	| { kind: 'bin'; op: '+' | '-' | '*' | '/'; left: CompiledExpr; right: CompiledExpr }
	| { kind: 'cmp'; op: CmpOp; left: CompiledExpr; right: CompiledExpr }
	| { kind: 'fn'; name: FormulaFnName; args: CompiledExpr[] };

/**
 * Extracts tight hyphenated identifier candidates (e.g. `play-time`, `a-b-c`) from
 * a token stream so hyphenated frontmatter keys can be resolved without re-scanning
 * `Object.keys(fields)` or re-tokenizing on every record.
 */
export function extractHyphenCandidates(expr: string, tokens: readonly MathToken[]): string[] {
	const set = new Set<string>();
	const n = tokens.length;
	let idx = 0;

	while (idx < n) {
		const startTok = tokens[idx];
		if (startTok.kind !== 'ident') {
			idx++;
			continue;
		}
		// Walk contiguous tight chain: ident ( '-' (ident | number) )+
		const segStarts: number[] = [startTok.start];
		const segEnds: number[] = [startTok.end];
		const segIsIdent: boolean[] = [true];
		let cursor = idx;

		while (cursor + 2 < n) {
			const minusTok = tokens[cursor + 1];
			const nextTok = tokens[cursor + 2];
			if (
				minusTok.kind === 'op'
				&& minusTok.value === '-'
				&& minusTok.start === tokens[cursor].end
				&& nextTok.start === minusTok.end
				&& (nextTok.kind === 'ident' || nextTok.kind === 'number')
			) {
				segStarts.push(nextTok.start);
				segEnds.push(nextTok.end);
				segIsIdent.push(nextTok.kind === 'ident');
				cursor += 2;
			} else {
				break;
			}
		}

		if (segStarts.length >= 2) {
			for (let s = 0; s < segStarts.length - 1; s++) {
				if (!segIsIdent[s]) continue;
				for (let e = segStarts.length - 1; e > s; e--) {
					set.add(expr.slice(segStarts[s], segEnds[e]));
				}
			}
		}
		idx = cursor + 1;
	}

	return [...set].sort((a, b) => b.length - a.length);
}

/**
 * CSP-safe recursive-descent math & expression compiler.
 * Compiles to a lightweight reusable AST (`CompiledExpr`) supporting:
 * + - * / () unary +/-, comparison operators (== != >= <= > <),
 * scientific notation numeric literals, string literals,
 * Math.abs/min/max/round/floor/ceil, bare functions abs/min/max/round/floor/ceil,
 * today(), len(arg), coalesce(a, b, ...), if(cond, thenVal, elseVal),
 * identifier resolution (including hyphenated keys), and days(startDate, endDate).
 * Never uses eval() or new Function().
 */
export class SafeMathCompiler {
	private tokens: MathToken[] = [];
	private pos = 0;
	private depth = 0;

	constructor(expr: string, hyphenatedKeys: readonly string[] = []) {
		if (expr.length > MAX_EXPR_LENGTH) {
			throw new Error(`Formula expression exceeds maximum length (${MAX_EXPR_LENGTH})`);
		}
		this.tokens = SafeMathCompiler.tokenize(expr, hyphenatedKeys);
	}

	getTokens(): readonly MathToken[] {
		return this.tokens;
	}

	private static formatTokenLabel(tok: MathToken): string {
		switch (tok.kind) {
			case 'op':
			case 'cmp':
				return tok.value;
			case 'number':
				return String(tok.value);
			case 'str':
				return JSON.stringify(tok.value);
			case 'days':
				return 'days';
			case 'func':
			case 'ident':
				return tok.name;
		}
	}

	private static tokenize(expr: string, hyphenatedKeys: readonly string[]): MathToken[] {
		const tokens: MathToken[] = [];
		const len = expr.length;

		let i = 0;
		while (i < len) {
			WS_RE.lastIndex = i;
			const wsMatch = WS_RE.exec(expr);
			if (wsMatch) {
				i += wsMatch[0].length;
				if (i >= len) break;
			}

			const ch = expr[i];

			// Comparison operators: ==, !=, >=, <=, >, <
			if (ch === '=' && expr[i + 1] === '=') {
				if (expr[i + 2] === '=') {
					throw new Error('Invalid operator: ===');
				}
				tokens.push({ kind: 'cmp', value: '==', start: i, end: i + 2 });
				i += 2;
				continue;
			}
			if (ch === '!' && expr[i + 1] === '=') {
				if (expr[i + 2] === '=') {
					throw new Error('Invalid operator: !==');
				}
				tokens.push({ kind: 'cmp', value: '!=', start: i, end: i + 2 });
				i += 2;
				continue;
			}
			if (ch === '>' && expr[i + 1] === '=') {
				tokens.push({ kind: 'cmp', value: '>=', start: i, end: i + 2 });
				i += 2;
				continue;
			}
			if (ch === '<' && expr[i + 1] === '=') {
				tokens.push({ kind: 'cmp', value: '<=', start: i, end: i + 2 });
				i += 2;
				continue;
			}
			if (ch === '>' || ch === '<') {
				tokens.push({ kind: 'cmp', value: ch, start: i, end: i + 1 });
				i++;
				continue;
			}

			if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '(' || ch === ')' || ch === ',') {
				tokens.push({ kind: 'op', value: ch, start: i, end: i + 1 });
				i++;
				continue;
			}

			// Quoted string literals ('...' or "...")
			if (ch === '"' || ch === "'") {
				const quote = ch;
				const start = i;
				i++;
				let value = '';
				let closed = false;
				while (i < len) {
					const c = expr[i];
					if (c === '\\' && i + 1 < len) {
						value += expr[i + 1];
						i += 2;
						continue;
					}
					if (c === quote) {
						i++;
						closed = true;
						break;
					}
					value += c;
					i++;
				}
				if (!closed) {
					throw new Error('Unterminated string literal in formula expression');
				}
				tokens.push({ kind: 'str', value, start, end: i });
				continue;
			}

			// Numeric literals (including scientific notation like 1e-7, 2.5E+3)
			NUM_RE.lastIndex = i;
			const numMatch = NUM_RE.exec(expr);
			if (numMatch) {
				const num = Number(numMatch[0]);
				if (!Number.isFinite(num)) {
					throw new Error(`Invalid number literal: ${numMatch[0]}`);
				}
				const end = i + numMatch[0].length;
				tokens.push({ kind: 'number', value: num, start: i, end });
				i = end;
				continue;
			}

			// Known hyphenated field keys (longest-first)
			let matchedHyphen = false;
			for (let h = 0; h < hyphenatedKeys.length; h++) {
				const hk = hyphenatedKeys[h];
				if (expr.startsWith(hk, i)) {
					const afterIdx = i + hk.length;
					if (afterIdx >= len || !IDENT_CHAR_RE.test(expr[afterIdx])) {
						tokens.push({ kind: 'ident', name: hk, start: i, end: afterIdx });
						i = afterIdx;
						matchedHyphen = true;
						break;
					}
				}
			}
			if (matchedHyphen) continue;

			// Identifiers, days(startDate, endDate), and whitelisted functions
			IDENT_RE.lastIndex = i;
			const identMatch = IDENT_RE.exec(expr);
			if (identMatch) {
				const start = i;
				const rawIdent = identMatch[0];
				i += rawIdent.length;

				// Look ahead past whitespace to see if this is a function call
				let lookahead = i;
				while (lookahead < len && WS_CHAR_RE.test(expr[lookahead])) lookahead++;
				const followedByParen = lookahead < len && expr[lookahead] === '(';

				if (followedByParen && rawIdent === 'days') {
					DAYS_ARGS_RE.lastIndex = lookahead;
					const daysMatch = DAYS_ARGS_RE.exec(expr);
					if (daysMatch) {
						const end = DAYS_ARGS_RE.lastIndex;
						const arg1 = daysMatch[1];
						const arg2 = daysMatch[2];
						const startIsToday = TODAY_CALL_RE.test(arg1);
						const endIsToday = TODAY_CALL_RE.test(arg2);
						tokens.push({
							kind: 'days',
							startKey: startIsToday ? 'today()' : arg1,
							endKey: endIsToday ? 'today()' : arg2,
							startIsToday,
							endIsToday,
							start,
							end,
						});
						i = end;
						continue;
					}
				}

				if (followedByParen && MATH_FN_RE.test(rawIdent)) {
					const fnName = (rawIdent.startsWith('Math.') ? rawIdent.slice(5) : rawIdent) as MathFnName;
					tokens.push({ kind: 'func', name: fnName, start, end: i });
				} else if (followedByParen && BUILTIN_FN_RE.test(rawIdent)) {
					tokens.push({ kind: 'func', name: rawIdent as FormulaFnName, start, end: i });
				} else if (!followedByParen && rawIdent.startsWith('Math.')) {
					throw new Error(`Invalid token: ${rawIdent}`);
				} else {
					tokens.push({ kind: 'ident', name: rawIdent, start, end: i });
				}
				continue;
			}

			throw new Error('Invalid characters in formula expression');
		}

		return tokens;
	}

	private peek(): MathToken | undefined {
		return this.tokens[this.pos];
	}

	private consumeOp(expected?: '+' | '-' | '*' | '/' | '(' | ')' | ','): string {
		const tok = this.tokens[this.pos++];
		if (!tok) throw new Error('Unexpected end of expression');
		if (tok.kind !== 'op' || (expected && tok.value !== expected)) {
			throw new Error(`Expected '${expected ?? 'operator'}', got '${SafeMathCompiler.formatTokenLabel(tok)}'`);
		}
		return tok.value;
	}

	private consume(): MathToken {
		const tok = this.tokens[this.pos++];
		if (!tok) throw new Error('Unexpected end of expression');
		return tok;
	}

	compile(): CompiledExpr {
		if (this.tokens.length === 0) return { kind: 'num', value: 0 };
		const ast = this.parseComparison();
		if (this.pos < this.tokens.length) {
			const extra = this.tokens[this.pos];
			throw new Error(`Unexpected token: ${SafeMathCompiler.formatTokenLabel(extra)}`);
		}
		return ast;
	}

	private parseComparison(): CompiledExpr {
		const left = this.parseExpression();
		const next = this.peek();
		if (next?.kind === 'cmp') {
			this.consume();
			const right = this.parseExpression();
			return { kind: 'cmp', op: next.value, left, right };
		}
		return left;
	}

	private parseExpression(): CompiledExpr {
		let left = this.parseTerm();
		while (true) {
			const next = this.peek();
			if (next?.kind === 'op' && (next.value === '+' || next.value === '-')) {
				this.consume();
				const right = this.parseTerm();
				left = { kind: 'bin', op: next.value, left, right };
			} else {
				break;
			}
		}
		return left;
	}

	private parseTerm(): CompiledExpr {
		let left = this.parseFactor();
		while (true) {
			const next = this.peek();
			if (next?.kind === 'op' && (next.value === '*' || next.value === '/')) {
				this.consume();
				const right = this.parseFactor();
				left = { kind: 'bin', op: next.value, left, right };
			} else {
				break;
			}
		}
		return left;
	}

	private parseFactor(): CompiledExpr {
		if (++this.depth > MAX_RECURSION_DEPTH) {
			throw new Error(`Formula expression exceeds maximum nesting depth (${MAX_RECURSION_DEPTH})`);
		}
		try {
			const tok = this.peek();
			if (!tok) throw new Error('Unexpected end of expression');

			if (tok.kind === 'op' && tok.value === '(') {
				this.consumeOp('(');
				const expr = this.parseComparison();
				this.consumeOp(')');
				return expr;
			}
			if (tok.kind === 'op' && tok.value === '-') {
				this.consume();
				return { kind: 'neg', arg: this.parseFactor() };
			}
			if (tok.kind === 'op' && tok.value === '+') {
				this.consume();
				return this.parseFactor();
			}

			if (tok.kind === 'func') {
				const fnName = tok.name;
				this.consume();
				this.consumeOp('(');
				if (fnName === 'today') {
					const closing = this.peek();
					if (!closing || closing.kind !== 'op' || closing.value !== ')') {
						throw new Error('today() takes no arguments');
					}
					this.consumeOp(')');
					return { kind: 'today' };
				}
				const args: CompiledExpr[] = [this.parseComparison()];
				while (this.peek()?.kind === 'op' && (this.peek() as { kind: 'op'; value: string }).value === ',') {
					this.consumeOp(',');
					args.push(this.parseComparison());
				}
				this.consumeOp(')');
				if (fnName === 'len' && args.length !== 1) {
					throw new Error('len() requires exactly 1 argument');
				}
				if (fnName === 'if' && args.length !== 3) {
					throw new Error('if() requires 3 arguments: if(condition, thenValue, elseValue)');
				}
				if (fnName === 'lookup' && args.length !== 2) {
					throw new Error('lookup() requires 2 arguments: lookup(linkValue, targetProp)');
				}
				return { kind: 'fn', name: fnName, args };
			}

			if (tok.kind === 'days') {
				this.consume();
				return {
					kind: 'days',
					startKey: tok.startKey,
					endKey: tok.endKey,
					...(tok.startIsToday ? { startIsToday: true } : {}),
					...(tok.endIsToday ? { endIsToday: true } : {}),
				};
			}

			if (tok.kind === 'number') {
				this.consume();
				return { kind: 'num', value: tok.value };
			}

			if (tok.kind === 'str') {
				this.consume();
				return { kind: 'str', value: tok.value };
			}

			if (tok.kind === 'ident') {
				this.consume();
				return { kind: 'ident', name: tok.name };
			}

			throw new Error(`Invalid token: ${SafeMathCompiler.formatTokenLabel(tok)}`);
		} finally {
			this.depth--;
		}
	}
}
