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

interface MathTable {
  readonly kind: 'table';
  readonly environment: 'array' | 'cases';
  readonly columns: string;
  readonly rows: readonly { readonly cells: MathNode[][]; readonly ruleAbove: boolean }[];
}

const symbols: Readonly<Record<string, string>> = {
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
  ldots: '…',
  cdots: '⋯',
  lvert: '|',
  rvert: '|',
  vert: '|',
  lbrace: '{',
  rbrace: '}',
  langle: '⟨',
  rangle: '⟩',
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
  'left',
  'right',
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
const plainMathCommand = new Map(
  Object.entries(symbols).map(([command, glyph]) => [glyph, command]),
);

const textNode = (value: string): MathNode => ({ kind: 'text', value });
const mathNode = (value: string): MathNode => ({ kind: 'math', value });

export function parseMath(source: string): MathNode[] | null {
  if (source.length > 8192) return null;
  const value = source.trim();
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

  function table(depth: number): MathTable {
    const environment = textArgument();
    if (environment !== 'array' && environment !== 'cases') {
      throw new Error('Unsupported math environment');
    }
    const columns = environment === 'array' ? textArgument().replace(/\s/gu, '') : 'll';
    if (!/^\|?[lcr](?:\|?[lcr])*\|?$/u.test(columns)) {
      throw new Error('Unsupported table columns');
    }
    const columnCount = columns.replaceAll('|', '').length;
    const rows: { cells: MathNode[][]; ruleAbove: boolean }[] = [];
    const separators = ['&', '\\\\', '\\end'];
    while (index < tokens.length) {
      while (tokens[index]?.trim() === '') index++;
      if (tokens[index] === '\\end' && rows.length) break;
      const ruleAbove = tokens[index] === '\\hline';
      if (ruleAbove) index++;
      const cells = [group(undefined, depth + 1, separators)];
      while (tokens[index] === '&') {
        index++;
        cells.push(group(undefined, depth + 1, separators));
      }
      if (cells.length > columnCount) throw new Error('Too many table cells');
      rows.push({ cells, ruleAbove });
      if (tokens[index] !== '\\\\') break;
      index++;
    }
    if (!rows.length || tokens[index++] !== '\\end' || textArgument() !== environment) {
      throw new Error('Unclosed math environment');
    }
    return { kind: 'table', environment, columns, rows };
  }

  function atom(token: string, depth: number): MathNode | null {
    if (token === '{') return { kind: 'group', parts: [group('}', depth + 1)] };
    if (token === '}') throw new Error('Unexpected group end');
    if (!token.startsWith('\\')) return mathNode(token === '-' ? '−' : token);
    const command = token.slice(1);
    if (command === 'begin') return table(depth);
    if (formatting.has(command)) {
      if (['left', 'right'].includes(command) && tokens[index] === '.') index++;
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
    if (['mathrm', 'mathbf', 'mathit', 'mathsf', 'mathcal', 'mathbb', 'boxed'].includes(command)) {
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

export function serializeMath(nodes: readonly MathNode[]): string {
  return nodes
    .map((node) => {
      if (node.kind === 'text')
        return '\\text{' + node.value.replace(/([{}%$#&_])/gu, '\\$1').replaceAll('\\\\', '') + '}';
      if (node.kind === 'math' && node.command && node.originalGlyph === node.value)
        return '\\' + node.command + ' ';
      if (node.kind === 'math')
        return Array.from(node.value, (char) => {
          if (char === '−') return '-';
          if (char === '\\') return '';
          if (/^[{}%$#&_~^]$/u.test(char))
            return '\\text{' + char.replace(/([{}%$#&_])/gu, '\\$1') + '}';
          return plainMathCommand.has(char) ? '\\' + plainMathCommand.get(char) + ' ' : char;
        }).join('');
      if (node.kind === 'table') {
        const start = '\\begin{' + node.environment + '}';
        const columns = node.environment === 'array' ? '{' + node.columns + '}' : '';
        const rows = node.rows.map(
          ({ cells, ruleAbove }) =>
            (ruleAbove ? '\\hline ' : '') + cells.map(serializeMath).join(' & '),
        );
        return start + columns + rows.join(' \\\\ ') + '\\end{' + node.environment + '}';
      }
      const [first, second] = node.parts.map(serializeMath);
      switch (node.kind) {
        case 'group':
          return (node.style ? '\\' + node.style : '') + '{' + first + '}';
        case 'fraction':
          return '\\frac{' + first + '}{' + second + '}';
        case 'root':
          return '\\sqrt' + (second === undefined ? '' : '[' + second + ']') + '{' + first + '}';
        case 'power':
          return '{' + first + '}^{' + second + '}';
        case 'subscript':
          return '{' + first + '}_{' + second + '}';
        case 'limit':
          return '\\lim_{' + second + '}';
      }
    })
    .join('');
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
              const style = ['text-align: ' + alignment];
              if (column.startsWith('|')) style.push('border-inline-start: 1px solid currentColor');
              if (index === columns.length - 1 && node.columns.endsWith('|')) {
                style.push('border-inline-end: 1px solid currentColor');
              }
              if (ruleAbove) style.push('border-block-start: 1px solid currentColor');
              cell.setAttribute('style', style.join('; '));
              return cell;
            }),
          ),
        );
        const grid = create('mtable', rows);
        return node.environment === 'cases'
          ? [create('mrow', [create('mo', [], '{'), grid])]
          : [grid];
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
        const doubleStruck: Readonly<Record<string, string>> = {
          R: 'ℝ',
          N: 'ℕ',
          Z: 'ℤ',
          Q: 'ℚ',
          C: 'ℂ',
        };
        const value = parts[0]?.textContent ?? '';
        if (Object.hasOwn(doubleStruck, value)) return [create('mi', [], doubleStruck[value])];
      }
      const element = create(tags[node.kind], parts);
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
