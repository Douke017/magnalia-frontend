import { fragmentRanges } from './equation-editor.component';

describe('Equation editor', () => {
  it('keeps source offsets for repeated numbers, negative signs, commands and powers', () => {
    const source = ' \\frac{10}{10} - \\pi x^{2}';
    const ranges = fragmentRanges(source, ['10', '10', '−', 'π', 'x', '2']);
    expect(ranges.map(({ start, end }) => source.slice(start, end))).toEqual([
      '10',
      '10',
      '-',
      '\\pi',
      'x',
      '2',
    ]);
    expect(ranges[0].start).not.toBe(ranges[1].start);
  });
  it('ignores prose, operator names and array markup without shifting the selected symbol', () => {
    const source =
      '\\text{Factor 2 } \\operatorname{sen} x + \\begin{array}{r|l} 2 & 4 \\\\ \\hline x & 1 \\end{array}';
    const ranges = fragmentRanges(source, ['x', '+', '2', '4', 'x', '1']);
    expect(ranges.length).toBe(6);
    expect(ranges[2].start).toBe(source.indexOf('2 &'));
  });
  it('maps double-struck sets and escaped braces to their complete source ranges', () => {
    const source = 'D_{(f \\circ g)} = \\mathbb{R} - \\{-2; -1\\}';
    const ranges = fragmentRanges(source, [...'D(f∘g)=ℝ−{−2;−1}']);
    expect(ranges.map((r) => source.slice(r.start, r.end))).toEqual([
      'D',
      '(',
      'f',
      '\\circ',
      'g',
      ')',
      '=',
      '\\mathbb{R}',
      '-',
      '\\{',
      '-',
      '2',
      ';',
      '-',
      '1',
      '\\}',
    ]);
  });
  it('falls back to the source when glyphs or the structure cannot be mapped reliably', () => {
    expect(fragmentRanges('x-1', ['x', '+', '1'])).toEqual([]);
    expect(fragmentRanges('x^2', ['x', '2', '2'])).toEqual([]);
    expect(fragmentRanges('\\unknown{a} + 1', ['+', '1'])).toEqual([]);
  });
});

it('maps explicit spaces and split digits of a lateral limit without changing the source', () => {
  const source = String.raw`1.\ \lim_{t \to 20^-} f(t)`;
  const glyphs = ['1', '.', 'lim', 't', '→', '2', '0', '−', 'f', '(', 't', ')'];
  const ranges = fragmentRanges(source, glyphs);
  expect(ranges.map(r => source.slice(r.start, r.end))).toEqual([
    '1', '.', '\\lim', 't', '\\to', '2', '0', '-', 'f', '(', 't', ')',
  ]);
  expect(ranges[5].end).toBe(ranges[6].start);
  expect(fragmentRanges('20^-', ['2', '1', '−'])).toEqual([]);
  expect(fragmentRanges('2 0', ['20'])).toEqual([]);
});
