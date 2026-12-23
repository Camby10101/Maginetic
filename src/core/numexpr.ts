// Maths in number fields: "32*2", "100/3", "(8+8)*2", and "+8", "-8", "*2" or "/2" to change the value in the field.
// A small parser of its own (no eval): numbers, + - * / and brackets.

export interface ReadNumberOptions {
  /** The value in the field before typing, for input that starts with an operator. */
  current: number;
  /** The field takes negative numbers: there "-8" is minus eight, and "+-8" takes 8 away. */
  negatives?: boolean;
}

type Tok = number | '+' | '-' | '*' | '/' | '(' | ')';

const MAX_LENGTH = 200;
const MAX_DEPTH = 64;

/** Splits text into numbers and operators. A unit after a number ("32px", "50 %", "45°") is left out. */
function tokenize(s: string): Tok[] | null {
  const out: Tok[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === ' ' || c === '\t' || c === '\u00a0') {
      i++;
      continue;
    }
    if (c === '+' || c === '-' || c === '*' || c === '/' || c === '(' || c === ')') {
      out.push(c);
      i++;
      continue;
    }
    const num = /^(?:\d+(?:\.\d*)?|\.\d+)/.exec(s.slice(i));
    if (!num) return null;
    out.push(parseFloat(num[0]));
    i += num[0].length;
    const unit = /^\s*(?:[a-z]+|%|°)/i.exec(s.slice(i));
    if (unit) i += unit[0].length;
  }
  return out;
}

/** Evaluates the tokens with the usual precedence: brackets, then signs, then * and /, then + and -. */
function evaluate(toks: Tok[]): number | null {
  let i = 0;
  let depth = 0;
  const peek = () => toks[i];
  function expr(): number | null {
    let v = term();
    while (v !== null && (peek() === '+' || peek() === '-')) {
      const op = toks[i++];
      const r = term();
      if (r === null) return null;
      v = op === '+' ? v + r : v - r;
    }
    return v;
  }
  function term(): number | null {
    let v = factor();
    while (v !== null && (peek() === '*' || peek() === '/')) {
      const op = toks[i++];
      const r = factor();
      if (r === null) return null;
      if (op === '/' && r === 0) return null;
      v = op === '*' ? v * r : v / r;
    }
    return v;
  }
  function factor(): number | null {
    const t = toks[i++];
    if (typeof t === 'number') return t;
    if (++depth > MAX_DEPTH) return null;
    let v: number | null = null;
    if (t === '-' || t === '+') {
      const f = factor();
      v = f === null ? null : t === '-' ? -f : f;
    } else if (t === '(') {
      v = expr();
      if (toks[i++] !== ')') v = null;
    }
    depth--;
    return v;
  }
  const v = expr();
  return v !== null && i === toks.length && Number.isFinite(v) ? v : null;
}

/**
 * Reads what was typed into a number field: a number or a sum. Text that starts with "+", "*" or "/" works on the
 * current value ("+8" adds 8, "*2" doubles it); so does "-" in fields that take no negative numbers ("-8" takes 8
 * away). Commas count as decimal points. Gives null for anything else.
 */
export function readNumber(text: string, o: ReadNumberOptions): number | null {
  const s = text.trim().replace(/,/g, '.').replace(/\u2212/g, '-').replace(/×/g, '*').replace(/÷/g, '/');
  if (!s || s.length > MAX_LENGTH) return null;
  const toks = tokenize(s);
  if (!toks?.length) return null;
  const first = toks[0];
  const relative = first === '+' || first === '*' || first === '/' || (first === '-' && !o.negatives);
  return evaluate(relative ? [o.current, ...toks] : toks);
}
