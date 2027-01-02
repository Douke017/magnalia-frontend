import { fragmentRanges } from './equation-editor.component';
import { TestBed } from '@angular/core/testing';
import { MathExpressionComponent } from './math-expression.component';
import { parseMath } from './math-expression';

describe('Presentación de expresiones', () => {
  it('presenta los acentos del solucionador junto a la fórmula sin editar la fuente', () => {
    const source = String.raw`\text{Demostraci\'on de la composici\'on}\quad x^2`;
    const fixture = TestBed.createComponent(MathExpressionComponent);
    fixture.componentRef.setInput('expression', source);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.textContent).toContain('Demostración de la composición');
    expect(root.querySelector('msup')).not.toBeNull();
    expect(root.querySelector('details')).toBeNull();
    expect(fixture.componentInstance.expression()).toBe(source);
  });

  it('acepta acentos agrupados, prosa mixta y símbolos de límites laterales', () => {
    expect(parseMath(String.raw`Composici\'{o}n en $x^2$ y se\~nal ping\"uino`)).toMatchObject([
      { value: 'Composición en ' },
      { kind: 'power' },
      { value: ' y señal pingüino' },
    ]);
    expect(
      parseMath(String.raw`\nearrow \lim_{x\to 1^-} f(x) \wedge \searrow \lim_{x\to 1^+} f(x)`),
    ).not.toBeNull();
  });

  it('permite consultar texto desconocido sin interpretarlo como HTML', () => {
    const fixture = TestBed.createComponent(MathExpressionComponent);
    const original = String.raw`\unknown{<img src=x>}`;
    fixture.componentRef.setInput('expression', original);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const details = root.querySelector('details')!;
    details.open = true;
    details.dispatchEvent(new Event('toggle'));
    fixture.detectChanges();
    expect(root.querySelector('code')?.textContent).toBe(original);
    expect(root.querySelector('img')).toBeNull();
  });
});

it('conserva comillas, numeración, tramos y subrayado con posiciones de edición originales', () => {
  const examples = [
    String.raw`\text{Usar \"una\" se\~nal}\quad x^2`,
    String.raw`\textcircled{1}\lim_{x\to 1^-}\begin{cases} x & x<1 \\ 2 & x\ge 1 \end{cases}`,
    String.raw`\begin{array}{l|l} -x^2 & x^2 \\ \underline{-x^2+x+1} & 1 \\ \quad \quad x+1 & \end{array}`,
    String.raw`\text{Demostraci\'on }x=2`,
  ];
  for (const source of examples) {
    const fixture = TestBed.createComponent(MathExpressionComponent);
    fixture.componentRef.setInput('expression', source);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelector('details')).toBeNull();
    const glyphs = Array.from(
      root.querySelectorAll('mn,mi,mo:not([data-decoration])'),
      (node) => node.textContent!,
    );
    const ranges = fragmentRanges(source, glyphs);
    expect(ranges.length).toBeGreaterThan(0);
    const x = ranges.find((r) => r.label === 'x')!;
    expect(source.slice(x.start, x.end)).toBe('x');
    if (source === examples[0]) expect(root.textContent).toContain('Usar "una" señal');
    if (source === examples[1]) {
      expect(root.textContent).toContain('①');
      expect(root.querySelectorAll('mtr')).toHaveLength(2);
      expect(root.querySelector('munder')).not.toBeNull();
      expect(source.slice(ranges[0].start, ranges[0].end)).toBe(String.raw`\textcircled{1}`);
    }
    if (source === examples[2]) {
      expect(root.querySelectorAll('mtr')).toHaveLength(3);
      expect(root.querySelector('mrow[style*="border-bottom"]')?.textContent).toBe('−x2+x+1');
    }
  }
});

it('distingue dos diéresis de las comillas escapadas', () => {
  expect(parseMath(String.raw`\text{ping\"uino y cig\"ueña}`)).toEqual([
    { kind: 'text', value: 'pingüino y cigüeña' },
  ]);
});

it('renders archived Round 3 systems, augmented matrices, and matrix variants while rejecting unclosed delimiters', () => {
  const archivedStep1 = String.raw`\left\{\begin{matrix}x-2y=3\\-2x+6y=-5\end{matrix}\right.\Rightarrow\left[\begin{array}{cc|c}1&-2&3\\-2&6&-5\end{array}\right]`;
  const archivedStep7 = String.raw`\left[\begin{array}{cc|c}1&0&4\\0&1&1/2\end{array}\right]\Rightarrow\begin{matrix}x=4\\y=\frac{1}{2}\end{matrix}`;
  const matrixVariants = String.raw`\begin{pmatrix}1&-1\\0&2\end{pmatrix}+\begin{bmatrix}3\\4\end{bmatrix}+\begin{vmatrix}a&b\\c&d\end{vmatrix}`;

  for (const source of [archivedStep1, archivedStep7, matrixVariants]) {
    const fixture = TestBed.createComponent(MathExpressionComponent);
    fixture.componentRef.setInput('expression', source);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelector('details')).toBeNull();
    expect(root.textContent).not.toContain('No se pudo mostrar esta fórmula');
    expect(fixture.componentInstance.expression()).toBe(source);
    const glyphs = Array.from(
      root.querySelectorAll('mn,mi,mo:not([data-decoration])'),
      (node) => node.textContent!,
    );
    const ranges = fragmentRanges(source, glyphs);
    expect(ranges.length).toBe(glyphs.length);
  }

  const step1Fixture = TestBed.createComponent(MathExpressionComponent);
  step1Fixture.componentRef.setInput('expression', archivedStep1);
  step1Fixture.detectChanges();
  const step1El: HTMLElement = step1Fixture.nativeElement;
  expect(step1El.querySelectorAll('mtable')).toHaveLength(2);
  expect(
    step1El.querySelector('mtd[style*="border-inline-start"]')?.textContent,
  ).toBe('3');

  const step7Fixture = TestBed.createComponent(MathExpressionComponent);
  step7Fixture.componentRef.setInput('expression', archivedStep7);
  step7Fixture.detectChanges();
  const step7El: HTMLElement = step7Fixture.nativeElement;
  expect(step7El.querySelectorAll('mtable')).toHaveLength(2);
  expect(step7El.querySelector('mfrac')?.textContent).toBe('12');

  const incomplete = String.raw`\left\{\begin{matrix}x-2y=3\\-2x+6y=-5\end{matrix}`;
  const brokenFixture = TestBed.createComponent(MathExpressionComponent);
  brokenFixture.componentRef.setInput('expression', incomplete);
  brokenFixture.detectChanges();
  const brokenEl: HTMLElement = brokenFixture.nativeElement;
  expect(brokenEl.textContent).toContain('No se pudo mostrar esta fórmula.');
  expect(brokenEl.querySelector('summary')?.textContent).toContain('Ver texto original');
});

it('keeps partial array rules, invisible padding and original selection offsets', () => {
  const source = String.raw`\begin{array}{l|r}x&y\\\cline{2-2}\phantom{-5x^2}z&\downarrow\end{array}`;
  const fixture = TestBed.createComponent(MathExpressionComponent);
  fixture.componentRef.setInput('expression', source);
  fixture.detectChanges();
  const host: HTMLElement = fixture.nativeElement;
  const cells = host.querySelectorAll('mtd');
  expect(cells).toHaveLength(4);
  expect(cells[2].getAttribute('style')).not.toContain('border-block-start');
  expect(cells[3].getAttribute('style')).toContain('border-block-start');
  const glyphs = [...host.querySelectorAll('mn,mi,mo')].map((el) => el.textContent ?? '');
  expect(glyphs).toEqual(['x', 'y', 'z', '↓']);
  expect(fragmentRanges(source, glyphs).map((r) => source.slice(r.start, r.end))).toEqual([
    'x',
    'y',
    'z',
    '\\downarrow',
  ]);
  expect(parseMath(source.replace('2-2', '2-9'))).toBeNull();
});

it('renders escaped Spanish and manuscript symbols without decoding executable syntax', () => {
  const source = "\\text{\\textquestiondown Cu\\'{a}l funci\\u00f3n? }\\therefore x\\dots";
  const fixture = TestBed.createComponent(MathExpressionComponent);
  fixture.componentRef.setInput('expression', source);
  fixture.detectChanges();
  const host: HTMLElement = fixture.nativeElement;
  expect(host.textContent).toContain('¿Cuál función?');
  expect(host.textContent).toContain('∴x…');
  expect(parseMath('\\text{\\u005ccommand}')).toBeNull();
});

it('maps a numeric root index after the radicand in MathML order', () => {
  const source = 'y=\\sqrt[3]{x^2}';
  expect(
    fragmentRanges(source, ['y', '=', 'x', '2', '3']).map((r) => source.slice(r.start, r.end)),
  ).toEqual(['y', '=', 'x', '2', '3']);
});

it('maps a circled dot without losing its command boundary', () => {
  expect(parseMath('\\odot')).toMatchObject([{ value: '⊙' }]);
  expect(fragmentRanges('\\odot', ['⊙'])).toEqual([{ start: 0, end: 5, label: '⊙' }]);
});

it.each([
  '3-\\ \\boxed{\\frac{7}{2} = \\frac{7}{2}} \\checkmark Existe, cumple',
  '1-\\ f(-3) = -3a + b \\quad \\checkmark Existe',
])('muestra la marca de comprobación sin perder la fórmula en %s', source => {
  const fixture = TestBed.createComponent(MathExpressionComponent);
  fixture.componentRef.setInput('expression', source);
  fixture.detectChanges();
  const root: HTMLElement = fixture.nativeElement;
  expect(root.querySelector('math')?.textContent).toContain('✓');
  expect(root.querySelector('details')).toBeNull();
});
