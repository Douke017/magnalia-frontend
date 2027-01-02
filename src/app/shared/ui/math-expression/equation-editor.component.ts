import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  model,
  signal,
  viewChild,
} from '@angular/core';
import { appendMath, doubleStruck, parseMath, symbols } from './math-expression';

interface Fragment {
  start: number;
  end: number;
  label: string;
}

// Use original offsets. Never rebuild a teacher's LaTeX from its visual representation.
export function fragmentRanges(source: string, glyphs: readonly string[]): Fragment[] {
  const ranges: Fragment[] = [];
  // Mask text and column descriptors that MathML does not emit as math glyphs.
  // Spaces keep the absolute UTF-16 offsets of every editable symbol.
  const structural =
    /\\(?:operatorname|text|textrm|textnormal)\s*\{(?:[^{}\\]|\\.|\{[^{}]*\})*\}|\\(?:begin|end)\{(?:cases|matrix|smallmatrix|pmatrix|bmatrix|Bmatrix|vmatrix|Vmatrix|aligned|gathered)\}|\\begin\{array\}\s*\{[lcr|\s]+\}|\\end\{array\}|\\(?:left|right|middle)\s*\.|\\hline\b|\\cline\s*\{\s*\d+\s*-\s*\d+\s*\}|\\phantom\s*\{[+\-0-9a-zA-Z^ ]{1,32}\}|\\\\|&/gu;
  const mathOnly = source.replace(structural, (part: string) => ' '.repeat(part.length));
  const tokens =
    /\\textcircled\s*\{\s*\d+\s*\}|\\mathbb\s*\{\s*[RNZQC]\s*\}|\\[a-zA-Z]+|\\.|lim(?: sup| inf)?|sin|cos|tan|log|ln|exp|max|min|\d+(?:[.,]\d+)?|[^\s{}^_$]/gu;
  // MathML puts the index after the radicand. Move only its token, keeping
  // source offsets intact. Complex roots fall back to direct editing.
  const ordered = [...mathOnly.matchAll(tokens)];
  for (const root of mathOnly.matchAll(/\\sqrt\[(\d+)\]\{[^{}]*\}/gu)) {
    const start = ordered.findIndex((token) => token.index === root.index + 5);
    const end = ordered.findIndex((token) => token.index >= root.index + root[0].length);
    if (start < 0 || ordered[start + 1]?.[0] !== root[1] || ordered[start + 2]?.[0] !== ']') {
      return [];
    }
    const index = ordered[start + 1];
    ordered.splice(start, 3);
    ordered.splice(end < 0 ? ordered.length : end - 3, 0, index);
  }
  for (const token of ordered) {
    const raw = token[0];
    let label = raw === '-' ? '−' : raw;
    if (raw.startsWith('\\')) {
      const cmd = raw.slice(1);
      if (cmd === ' ') continue;
      if (cmd.startsWith('textcircled') && cmd.includes('{')) {
        const number = Number(cmd.slice(cmd.indexOf('{') + 1, -1));
        if (number > 20) return [];
        label = number === 0 ? '⓪' : String.fromCodePoint(0x245f + number);
      } else if (cmd.startsWith('mathbb') && cmd.includes('{')) {
        label = doubleStruck[cmd.slice(cmd.indexOf('{') + 1, -1).trim()];
      } else if (cmd === '|') label = '‖';
      else if (/^[{}%$#_|\[\]]$/u.test(cmd)) label = cmd;
      else if (Object.hasOwn(symbols, cmd)) label = symbols[cmd];
      else if (
        /^(?:[dt]?frac|sqrt|left|right|middle|underline|boxed|mathrm|mathbf|mathit|mathcal|mathsf|displaystyle|limits|,|;|!|quad|qquad|\(|\)|\[|\])$/u.test(
          cmd,
        )
      )
        continue;
      else return [];
    }
    // In 20^- the exponent belongs to the last digit. MathML emits
    // separate numbers; map only exact, contiguous slices of this token.
    if (/^\d+$/u.test(raw) && label !== glyphs[ranges.length]) {
      let offset = 0;
      while (offset < raw.length) {
        const glyph = glyphs[ranges.length];
        if (!glyph || !/^\d+$/u.test(glyph) || !raw.startsWith(glyph, offset)) return [];
        const start = token.index + offset;
        ranges.push({ start, end: start + glyph.length, label: glyph });
        offset += glyph.length;
      }
      continue;
    }
    if (label !== glyphs[ranges.length]) return [];
    ranges.push({ start: token.index, end: token.index + raw.length, label });
  }
  return ranges.length === glyphs.length ? ranges : [];
}

@Component({
  selector: 'app-equation-editor',
  templateUrl: './equation-editor.component.html',
  styleUrl: './equation-editor.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EquationEditorComponent {
  readonly value = model.required<string>();
  private readonly preview = viewChild<ElementRef<HTMLElement>>('preview');
  private readonly source = viewChild<ElementRef<HTMLTextAreaElement>>('source');
  protected readonly raw = signal(false);
  protected readonly tools = signal(true);
  protected readonly functions = signal(false);
  protected readonly fragments = signal<Fragment[]>([]);
  protected readonly position = signal(-1);
  protected readonly active = computed(() => this.fragments()[this.position()]);
  protected readonly nodes = computed(() => parseMath(this.value()));
  protected readonly showSource = computed(() => this.raw() || !this.fragments().length);
  protected readonly keys = computed(() =>
    this.functions()
      ? ([
          ['x²', '^{2}'],
          ['xⁿ', '^{}', 2],
          ['√', '\\sqrt{}', 6],
          ['a/b', '\\frac{}{}', 6],
          ['π', '\\pi '],
          ['∞', '\\infty '],
          ['sin', '\\sin '],
          ['cos', '\\cos '],
          ['tan', '\\tan '],
          ['ln', '\\ln '],
          ['∫', '\\int '],
          ['→', '\\to '],
          ['≤', '\\le '],
          ['≥', '\\ge '],
          ['≠', '\\ne '],
          ['±', '\\pm '],
          ['(', '('],
          [')', ')'],
        ] as const)
      : ([
          ['7', '7'],
          ['8', '8'],
          ['9', '9'],
          ['+', '+'],
          ['−', '-'],
          ['x', 'x'],
          ['4', '4'],
          ['5', '5'],
          ['6', '6'],
          ['×', '\\times '],
          ['÷', '\\div '],
          ['y', 'y'],
          ['1', '1'],
          ['2', '2'],
          ['3', '3'],
          ['0', '0'],
          ['.', '.'],
          ['=', '='],
        ] as const),
  );

  constructor() {
    effect(() => {
      const host = this.preview()?.nativeElement;
      if (!host) return;
      appendMath(host, this.nodes() ?? []);
      host.querySelectorAll('math').forEach((node) => node.setAttribute('display', 'block'));
      const glyphs = [...host.querySelectorAll('mn,mi,mo:not([data-decoration])')];
      const ranges = fragmentRanges(
        this.value(),
        glyphs.map((g) => g.textContent ?? ''),
      );
      this.fragments.set(ranges);
      if (!ranges.length) return;
      glyphs.forEach((glyph, i) => {
        glyph.setAttribute('data-fragment', String(i));
        glyph.setAttribute('style', 'cursor:pointer');
      });
    });
    effect(() => {
      const host = this.preview()?.nativeElement;
      const current = this.active();
      host?.querySelectorAll('[data-fragment]').forEach((glyph, i) => {
        const selected = current && i === this.position();
        glyph.setAttribute(
          'style',
          selected
            ? 'cursor:pointer;background:#ffea87;outline:3px solid #b47a00;outline-offset:3px;border-radius:50%'
            : 'cursor:pointer',
        );
      });
    });
  }

  protected pick(event: MouseEvent): void {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const glyph = target.closest('[data-fragment]');
    if (glyph) {
      this.select(Number(glyph.getAttribute('data-fragment')));
      return;
    }
    // A tap may land on the outline or on a MathML container between symbols.
    // Keep native scrolling and only accept short misses within the preview.
    const preview = this.preview()?.nativeElement;
    if (!preview) return;
    let bestDistance = 16;
    let nearest = -1;
    for (const node of preview.querySelectorAll('[data-fragment]')) {
      const box = node.getBoundingClientRect();
      if (!box.width || !box.height) continue;
      const dx = Math.max(box.left - event.clientX, event.clientX - box.right, 0);
      const dy = Math.max(box.top - event.clientY, event.clientY - box.bottom, 0);
      const distance = Math.hypot(dx, dy);
      if (distance < bestDistance) {
        nearest = Number(node.getAttribute('data-fragment'));
        bestDistance = distance;
      }
    }
    if (nearest >= 0) this.select(nearest);
  }

  protected erase(): void {
    const el = this.source()?.nativeElement;
    if (!el) return;
    if (!this.active()) {
      if (!this.showSource()) return;
      if (el.selectionStart === el.selectionEnd) {
        const end = el.selectionStart;
        const previous = Array.from(el.value.slice(0, end)).at(-1);
        if (!previous) return;
        el.setSelectionRange(end - previous.length, end);
      }
    }
    this.insert('');
  }

  protected select(position: number): void {
    const fragment = this.fragments()[position];
    if (!fragment) return;
    this.position.set(position);
    this.tools.set(true);
    const el = this.source()?.nativeElement;
    el?.setSelectionRange(fragment.start, fragment.end);
    this.preview()
      ?.nativeElement.querySelector('[data-fragment="' + position + '"]')
      ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }
  protected update(el: HTMLTextAreaElement): void {
    this.position.set(-1);
    this.value.set(el.value);
  }
  protected insert(text: string, offset = text.length): void {
    const el = this.source()?.nativeElement;
    if (!el) return;
    const active = this.active();
    const power = text.startsWith('^');
    // With no visible cursor or selected symbol, a key appends instead of replacing hidden text.
    const start = active
      ? power
        ? active.end
        : active.start
      : this.showSource()
        ? el.selectionStart
        : this.value().length;
    const end = active?.end ?? (this.showSource() ? el.selectionEnd : start);
    if (this.value().length - (end - start) + text.length > 4096) return;
    el.setRangeText(text, start, end, 'end');
    el.setSelectionRange(start + offset, start + offset);
    this.update(el);
    if (offset !== text.length) {
      this.raw.set(true);
      this.tools.set(true);
    }
  }
}
