export const doubleStruck: Readonly<Record<string, string>> = {
  R: 'ℝ',
  N: 'ℕ',
  Z: 'ℤ',
  Q: 'ℚ',
  C: 'ℂ',
};

export type MathNode =
  | {
      readonly kind: 'math';
      value: string;
      readonly originalGlyph?: string;
      readonly command?: string;
    }
  | { readonly kind: 'text'; value: string }
  | {
      readonly kind: 'fraction' | 'root' | 'power' | 'subscript' | 'limit' | 'group';
      readonly parts: MathNode[][];
      readonly style?: string;
    }
  | MathTable;

type TableEnvironment =
  | 'array'
  | 'cases'
  | 'matrix'
  | 'smallmatrix'
  | 'pmatrix'
  | 'bmatrix'
  | 'Bmatrix'
  | 'vmatrix'
  | 'Vmatrix'
  | 'aligned'
  | 'gathered';

const TABLE_ENVIRONMENTS = new Set<string>([
  'array',
  'cases',
  'matrix',
  'smallmatrix',
  'pmatrix',
  'bmatrix',
  'Bmatrix',
  'vmatrix',
  'Vmatrix',
  'aligned',
  'gathered',
]);

const TABLE_FENCES: Readonly<Partial<Record<TableEnvironment, readonly [string, string]>>> = {
  pmatrix: ['(', ')'],
  bmatrix: ['[', ']'],
  Bmatrix: ['{', '}'],
  vmatrix: ['|', '|'],
  Vmatrix: ['‖', '‖'],
};

type TableRule = boolean | { first: number; last: number };

interface MathTable {
  readonly kind: 'table';
  readonly environment: TableEnvironment;
  readonly columns: string;
  readonly rows: readonly { readonly cells: MathNode[][]; readonly ruleAbove: TableRule }[];
}

export const symbols: Readonly<Record<string, string>> = {
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  theta: 'θ',
  lambda: 'λ',
  mu: 'μ',
  pi: 'π',
  Delta: 'Δ',
  delta: 'δ',
  epsilon: 'ε',
  varepsilon: 'ϵ',
  phi: 'φ',
  omega: 'ω',
  infty: '∞',
  checkmark: '✓',
  to: '→',
  rightarrow: '→',
  longrightarrow: '⟶',
  leftarrow: '←',
  Rightarrow: '⇒',
  implies: '⇒',
  leftrightarrow: '↔',
  mapsto: '↦',
  cdot: '·',
  times: '×',
  circ: '∘',
  mid: '∣',
  div: '÷',
  pm: '±',
  mp: '∓',
  le: '≤',
  leq: '≤',
  ge: '≥',
  geq: '≥',
  ne: '≠',
  neq: '≠',
  approx: '≈',
  wedge: '∧',
  vee: '∨',
  nearrow: '↗',
  searrow: '↘',
  Leftrightarrow: '⇔',
  iff: '⇔',
  equiv: '≡',
  in: '∈',
  notin: '∉',
  subset: '⊂',
  setminus: '∖',
  cup: '∪',
  cap: '∩',
  emptyset: '∅',
  forall: '∀',
  exists: '∃',
  int: '∫',
  sum: '∑',
  prod: '∏',
  partial: '∂',
  dots: '…',
  therefore: '∴',
  odot: '⊙',
  downarrow: '↓',
  ldots: '…',
  cdots: '⋯',
  lvert: '|',
  rvert: '|',
  vert: '|',
  lbrace: '{',
  rbrace: '}',
  langle: '⟨',
  rangle: '⟩',
  lceil: '⌈',
  rceil: '⌉',
  lfloor: '⌊',
  rfloor: '⌋',
  sin: 'sin',
  cos: 'cos',
  tan: 'tan',
  log: 'log',
  ln: 'ln',
  exp: 'exp',
  max: 'max',
  min: 'min',
  lim: 'lim',
  limsup: 'lim sup',
  liminf: 'lim inf',
};
const formatting = new Set([
  'middle',
  'big',
  'Big',
  'bigl',
  'bigr',
  'Bigl',
  'Bigr',
  'displaystyle',
  'textstyle',
  'limits',
]);
const spacing = new Set([',', ';', ':', '!', ' ', 'quad', 'qquad', 'enspace', '\\']);

const textNode = (value: string): MathNode => ({ kind: 'text', value });
const mathNode = (value: string): MathNode => ({ kind: 'math', value });

// Decode only printable Spanish characters. Never turn an escape into TeX syntax.
function displaySpanishText(source: string): string {
  return source.replace(
    /\\\\|\\textquestiondown\b\s?|\\u(00[\da-fA-F]{2})/gu,
    (raw: string, code?: string) => {
      if (!code) return raw.startsWith('\\textquestiondown') ? '¿' : raw;
      const char = String.fromCharCode(parseInt(code, 16));
      return /^[áéíóúüñ¿¡]$/iu.test(char) ? char : raw;
    },
  );
}

// Interpret display escapes without rewriting the stored source or editor offsets.
// Consume row breaks as a pair. In Spanish \" can also delimit quoted text.
function displayEscapes(source: string): string {
  return displaySpanishText(source).replace(
    /\\\\|(?<!\p{L})\\"([^"\\{}]*)\\"|\\textcircled\s*\{\s*(0|[1-9]|1\d|20)\s*\}|\\(['"~])(?:\{([aeiouAEIOUnN]|\\i)\}|([aeiouAEIOUnN]|\\i\b))|\\"/gu,
    (
      original,
      quote?: string,
      number?: string,
      accent?: string,
      grouped?: string,
      single?: string,
    ) => {
      if (quote !== undefined) return '"' + quote + '"';
      if (number !== undefined)
        return number === '0' ? '⓪' : String.fromCodePoint(0x245f + Number(number));
      const letter = grouped ?? single;
      if (!letter) return original === '\\"' ? '"' : original;
      if (accent === '"' && !/[uU]/u.test(letter)) return '"' + original.slice(2);
      const base = letter === '\\i' ? 'i' : letter;
      const mark = accent === "'" ? '\u0301' : accent === '~' ? '\u0303' : '\u0308';
      return (base + mark).normalize('NFC');
    },
  );
}

export function parseMath(source: string): MathNode[] | null {
  if (source.length > 8192) return null;
  const value = displayEscapes(source.trim());
  if (!value) return [];
  const inline = /\$\$([\s\S]*?)\$\$|\$([^$]+)\$|\\\((.*?)\\\)|\\\[([\s\S]*?)\\\]/gu;
  const segments = Array.from(value.matchAll(inline));
  if (segments.length) {
    const result: MathNode[] = [];
    let cursor = 0;
    for (const segment of segments) {
      const prose = value.slice(cursor, segment.index);
      if (/[\\$]/u.test(prose)) return null;
      if (prose) result.push(textNode(prose));
      const formula = parseMath(segment.slice(1).find((part) => part !== undefined) ?? '');
      if (!formula) return null;
      result.push(...formula);
      cursor = segment.index + segment[0].length;
    }
    const remainder = value.slice(cursor);
    if (/[\\$]/u.test(remainder)) return null;
    if (remainder) result.push(textNode(remainder));
    return result;
  }

  if (!/[\\$^_{}]/u.test(value) && /\p{L}{3,}\s+\p{L}{2,}/u.test(value)) return [textNode(value)];

  if (!/[\\$]/u.test(value) && (value.match(/\p{L}{3,}/gu)?.length ?? 0) >= 3) {
    const inlineExpr =
      /\([^()]*[\^_][^()]*\)|(?<![\p{L}\d])[\p{L}\d]+(?:[\^_](?:\{[^}]+\}|[\p{L}\d]+))+/gu;
    const matches = Array.from(value.matchAll(inlineExpr));
    if (matches.length) {
      const mixed: MathNode[] = [];
      let cursor = 0;
      for (const match of matches) {
        const before = value.slice(cursor, match.index);
        if (before) mixed.push(textNode(before));
        const parsed = parseMath(match[0]);
        if (parsed) mixed.push(...parsed);
        else mixed.push(textNode(match[0]));
        cursor = match.index + match[0].length;
      }
      const after = value.slice(cursor);
      if (after) mixed.push(textNode(after));
      return mixed;
    }
    return [textNode(value)];
  }

  const tokens = value.match(/\\(?:[A-Za-z]+|[\s\S])|[\s\S]/gu) ?? [];
  let index = 0;

  function group(end?: string, depth = 0, separators: readonly string[] = []): MathNode[] {
    if (depth > 32) throw new Error('Math exceeds nesting limit');
    const result: MathNode[] = [];
    while (index < tokens.length && tokens[index] !== end && !separators.includes(tokens[index])) {
      const token = tokens[index++];
      if (token === '$' || ['\\(', '\\)', '\\[', '\\]'].includes(token)) continue;
      if (token === '^' || token === '_') {
        let trailing = result.at(-1);
        while (trailing?.kind === 'math' && /^\s+$/u.test(trailing.value)) {
          result.pop();
          trailing = result.at(-1);
        }
        const base = result.pop();
        if (!base) throw new Error('Missing base');
        const kind =
          token === '^'
            ? 'power'
            : base.kind === 'math' && base.value === 'lim'
              ? 'limit'
              : 'subscript';
        result.push({ kind, parts: [[base], argument(depth)] });
      } else {
        const node = atom(token, depth);
        if (node) result.push(node);
      }
    }
    if (end && tokens[index++] !== end) throw new Error('Unclosed math group');
    return mergeAtoms(result);
  }

  function argument(depth: number): MathNode[] {
    while (tokens[index]?.trim() === '') index++;
    const token = tokens[index++];
    if (!token) throw new Error('Missing math argument');
    return token === '{' ? group('}', depth + 1) : [atom(token, depth + 1) ?? mathNode('')];
  }

  function textArgument(depth = 0): string {
    if (depth > 32) throw new Error('Text exceeds nesting limit');
    while (tokens[index]?.trim() === '') index++;
    if (tokens[index++] !== '{') throw new Error('Missing text group');
    let value = '';
    let level = 1;
    while (index < tokens.length) {
      const token = tokens[index++];
      if (token === '{') level++;
      if (token === '}' && --level === 0) return value;
      if (token === '\\text') {
        value += textArgument(depth + 1);
        continue;
      }
      if (token.startsWith('\\') && !/^(?:\\[{}%$#&_ ]|\\textbackslash)$/u.test(token))
        throw new Error('Unsupported text command');
      value += token === '\\textbackslash' ? '' : token.replace(/^\\/u, '');
    }
    throw new Error('Unclosed text group');
  }

  function readDelimiter(): MathNode | null {
    while (tokens[index]?.trim() === '') index++;
    const delim = tokens[index++];
    if (!delim) throw new Error('Missing delimiter');
    if (delim === '.') return null;
    if (delim === '\\|') return { kind: 'math', value: '‖', originalGlyph: '‖', command: '|' };
    if (/^(?:[()[\]|/{}]|\\[{}\[\]|])$/u.test(delim)) {
      return mathNode(delim.replace(/^\\/u, ''));
    }
    if (delim.startsWith('\\')) {
      const name = delim.slice(1);
      if (Object.hasOwn(symbols, name)) {
        return {
          kind: 'math',
          value: symbols[name],
          originalGlyph: symbols[name],
          command: name,
        };
      }
    }
    throw new Error('Unsupported delimiter');
  }

  function table(depth: number): MathTable {
    const rawEnvironment = textArgument();
    if (!TABLE_ENVIRONMENTS.has(rawEnvironment)) {
      throw new Error('Unsupported math environment');
    }
    const environment = rawEnvironment as TableEnvironment;
    const explicitColumns =
      environment === 'array' ? textArgument().replace(/\s/gu, '') : null;
    if (explicitColumns !== null && !/^\|?[lcr](?:\|?[lcr])*\|?$/u.test(explicitColumns)) {
      throw new Error('Unsupported table columns');
    }
    const explicitColumnCount =
      explicitColumns !== null ? explicitColumns.replaceAll('|', '').length : null;
    const rows: { cells: MathNode[][]; ruleAbove: TableRule }[] = [];
    const separators = ['&', '\\\\', '\\end'];
    while (index < tokens.length) {
      while (tokens[index]?.trim() === '') index++;
      if (tokens[index] === '\\end' && rows.length) break;
      let ruleAbove: TableRule = tokens[index] === '\\hline';
      if (ruleAbove) {
        index++;
      } else if (tokens[index] === '\\cline' && explicitColumnCount !== null) {
        index++;
        const bounds = /^(\d+)\s*-\s*(\d+)$/u.exec(textArgument().trim());
        if (!bounds) throw new Error('Invalid partial rule');
        const first = Number(bounds[1]);
        const last = Number(bounds[2]);
        if (first < 1 || first > last || last > explicitColumnCount) {
          throw new Error('Partial rule outside array');
        }
        ruleAbove = { first, last };
      }
      const cells = [group(undefined, depth + 1, separators)];
      while (tokens[index] === '&') {
        index++;
        cells.push(group(undefined, depth + 1, separators));
      }
      if (explicitColumnCount !== null && cells.length > explicitColumnCount) {
        throw new Error('Too many table cells');
      }
      rows.push({ cells, ruleAbove });
      if (tokens[index] !== '\\\\') break;
      index++;
    }
    if (!rows.length || tokens[index++] !== '\\end' || textArgument() !== environment) {
      throw new Error('Unclosed math environment');
    }
    const maxColumns = Math.max(1, ...rows.map((row) => row.cells.length));
    const columns =
      explicitColumns ??
      (environment === 'cases'
        ? 'l'.repeat(maxColumns)
        : environment === 'aligned'
          ? Array.from({ length: maxColumns }, (_, col) => (col % 2 === 0 ? 'r' : 'l')).join('')
          : 'c'.repeat(maxColumns));
    return { kind: 'table', environment, columns, rows };
  }

  function atom(token: string, depth: number): MathNode | null {
    if (token === '{') return { kind: 'group', parts: [group('}', depth + 1)] };
    if (token === '}') throw new Error('Unexpected group end');
    if (!token.startsWith('\\')) return mathNode(token === '-' ? '−' : token);
    const command = token.slice(1);
    if (command === 'begin') return table(depth);
    if (command === 'phantom') {
      const padding = textArgument();
      if (!/^[+\-0-9a-zA-Z^ ]{1,32}$/u.test(padding)) throw new Error('Unsupported padding');
      return mathNode(' '.repeat(padding.length * 2));
    }
    if (command === 'left') {
      const open = readDelimiter();
      const body = group('\\right', depth + 1);
      const close = readDelimiter();
      return {
        kind: 'group',
        parts: [
          mergeAtoms([
            ...(open ? [open] : []),
            ...body,
            ...(close ? [close] : []),
          ]),
        ],
      };
    }
    if (command === 'right') throw new Error('Unexpected right delimiter');
    if (command === '|') return { kind: 'math', value: '‖', originalGlyph: '‖', command: '|' };
    if (formatting.has(command)) {
      if (command === 'middle' && tokens[index] === '.') index++;
      return null;
    }
    if (spacing.has(command)) return mathNode(' ');
    if (['frac', 'dfrac', 'tfrac'].includes(command)) {
      return { kind: 'fraction', parts: [argument(depth), argument(depth)] };
    }
    if (command === 'sqrt') {
      const root = tokens[index] === '[' ? (index++, group(']', depth + 1)) : null;
      const radicand = argument(depth);
      return { kind: 'root', parts: root ? [radicand, root] : [radicand] };
    }
    if (['text', 'textrm', 'textnormal', 'operatorname'].includes(command))
      return textNode(textArgument());
    if (
      ['mathrm', 'mathbf', 'mathit', 'mathsf', 'mathcal', 'mathbb', 'boxed', 'underline'].includes(
        command,
      )
    ) {
      return { kind: 'group', parts: [argument(depth)], style: command };
    }
    if (Object.hasOwn(symbols, command))
      return { kind: 'math', value: symbols[command], originalGlyph: symbols[command], command };
    if (/^[{}%$#&_|\[\]]$/u.test(command)) return mathNode(command);
    throw new Error('Unsupported math command');
  }

  try {
    return group();
  } catch {
    return null;
  }
}

function mergeAtoms(nodes: MathNode[]): MathNode[] {
  const merged: MathNode[] = [];
  for (const node of nodes) {
    const previous = merged.at(-1);
    if (node.kind === 'math' && !node.command && previous?.kind === 'math' && !previous.command)
      previous.value += node.value;
    else merged.push(node);
  }
  return merged;
}

export function appendMath(
  container: HTMLElement,
  nodes: readonly MathNode[],
  selected?: MathNode,
): void {
  const document = container.ownerDocument;
  function create(tag: string, children: Node[] = [], text?: string): Element {
    const element = document.createElementNS('http://www.w3.org/1998/Math/MathML', tag);
    if (text !== undefined) element.textContent = text;
    element.append(...children);
    return element;
  }
  function render(list: readonly MathNode[]): Node[] {
    return list.flatMap((node): Node[] => {
      if (node.kind === 'text') return [create('mtext', [], node.value)];
      if (node.kind === 'math') {
        const tokens =
          node.value.match(
            /(?:lim(?: sup| inf)?|sin|cos|tan|log|ln|exp|max|min)|\d+(?:[.,]\d+)?|[\s\S]/gu,
          ) ?? [];
        const parts = tokens.map((value) => {
          if (!value.trim()) {
            const space = create('mspace');
            space.setAttribute('width', '0.25em');
            return space;
          }
          return create(
            /^\d/u.test(value) ? 'mn' : /^\p{L}$/u.test(value) ? 'mi' : 'mo',
            [],
            value,
          );
        });
        if (node !== selected) return parts;
        const active = create('mrow', parts.length ? parts : [create('mo', [], '□')]);
        active.setAttribute('mathbackground', '#dce8ff');
        active.setAttribute('mathcolor', '#172744');
        return [active];
      }
      if (node.kind === 'table') {
        const columns = Array.from(node.columns.matchAll(/\|?[lcr]/gu), ([column]) => column);
        const rows = node.rows.map(({ cells, ruleAbove }) =>
          create(
            'mtr',
            columns.map((column, index) => {
              const alignment = column.endsWith('l')
                ? 'left'
                : column.endsWith('r')
                  ? 'right'
                  : 'center';
              const cell = create('mtd', render(cells[index] ?? []));
              const style = ['text-align: ' + alignment, 'padding: 0.1em 0.34em'];
              if (column.startsWith('|')) {
                style.push('border-inline-start: 1px solid currentColor');
                style.push('padding-inline-start: 0.45em');
              }
              if (index === columns.length - 1 && node.columns.endsWith('|')) {
                style.push('border-inline-end: 1px solid currentColor');
                style.push('padding-inline-end: 0.45em');
              }
              if (
                ruleAbove === true ||
                (ruleAbove && index + 1 >= ruleAbove.first && index + 1 <= ruleAbove.last)
              ) {
                style.push('border-block-start: 1px solid currentColor');
              }
              cell.setAttribute('style', style.join('; '));
              return cell;
            }),
          ),
        );
        const grid = create('mtable', rows);
        if (node.environment === 'cases') {
          const brace = create('mo', [], '{');
          brace.setAttribute('data-decoration', '');
          return [create('mrow', [brace, grid])];
        }
        const fences = TABLE_FENCES[node.environment];
        if (!fences) return [grid];
        const openFence = create('mo', [], fences[0]);
        openFence.setAttribute('data-decoration', '');
        const closeFence = create('mo', [], fences[1]);
        closeFence.setAttribute('data-decoration', '');
        return [create('mrow', [openFence, grid, closeFence])];
      }
      const parts = node.parts.map((child) => create('mrow', render(child)));
      const tags = {
        group: 'mrow',
        fraction: 'mfrac',
        root: parts.length > 1 ? 'mroot' : 'msqrt',
        power: 'msup',
        subscript: 'msub',
        limit: 'munder',
      };
      if (node.style === 'mathbb') {
        const value = parts[0]?.textContent ?? '';
        if (Object.hasOwn(doubleStruck, value)) return [create('mi', [], doubleStruck[value])];
      }
      const element = create(tags[node.kind], parts);
      if (node.style === 'underline') {
        element.setAttribute(
          'style',
          'border-bottom: 1px solid currentColor; padding-bottom: 0.12em',
        );
      }
      if (node.style === 'boxed') {
        element.setAttribute('style', 'border: 1px solid currentColor; padding: 0.1em 0.2em');
      }
      return [element];
    });
  }
  container.replaceChildren();
  let formula: MathNode[] = [];
  const flush = () => {
    if (formula.length) container.append(create('math', [create('mrow', render(formula))]));
    formula = [];
  };
  for (const node of nodes) {
    if (node.kind === 'text') {
      flush();
      if (node === selected) {
        const active = document.createElement('mark');
        active.textContent = node.value || '□';
        container.append(active);
      } else container.append(document.createTextNode(node.value));
    } else formula.push(node);
  }
  flush();
}
