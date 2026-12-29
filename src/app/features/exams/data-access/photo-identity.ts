import type { Mask } from './image-preprocessing.cpu';

export type Candidate = { id: string; nombre: string; correo?: string | null };
export type Reading = { text: string; confidence: number; region: Mask };
export type PageIdentity =
  { kind: 'unread' } | { kind: 'ambiguous' } | { kind: 'unique'; id: string };

export function bookletIdentity(pages: readonly PageIdentity[]): PageIdentity {
  let result: PageIdentity = { kind: 'unread' };
  for (const page of pages) {
    if (page.kind === 'unread') continue;
    if (page.kind === 'ambiguous' || (result.kind === 'unique' && result.id !== page.id))
      return { kind: 'ambiguous' };
    result = page;
  }
  return result;
}

export function normalizeQuery(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/gu, '')
    .toLocaleLowerCase('es')
    .trim();
}

function words(value: string): string[] {
  return (
    value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/gu, '')
      .toUpperCase()
      .match(/[A-Z]+/gu) ?? []
  );
}

// A single OCR error may suggest a region, but never certifies a match.
function resembles(token: string, expected: string): boolean {
  if (token === expected) return token.length >= 3;
  if (expected.length < 5 || Math.abs(token.length - expected.length) > 1) return false;
  let i = 0,
    j = 0,
    errors = 0;
  while (i < token.length && j < expected.length) {
    if (token[i] === expected[j]) {
      i++;
      j++;
      continue;
    }
    if (++errors > 1) return false;
    if (token.length >= expected.length) i++;
    if (token.length <= expected.length) j++;
  }
  return errors + token.length - i + expected.length - j <= 1;
}

export function checkIdentity(
  lines: readonly Reading[],
  roster: readonly Candidate[],
): { identity: PageIdentity; masks: Mask[] } {
  const names = roster.map((s) => ({ id: s.id, tokens: words(s.nombre).sort() }));

  const matches = new Set<string>();
  const masks: Mask[] = [];
  let uncertain = false;
  for (const line of lines) {
    const tokens = words(line.text);
    const labelled =
      /\b(NOMBRE[S]?|APELLIDOS?|ESTUDIANTE|ALUMN[OA]|CORREO|CEDULA|MATRICULA)\b/u.test(
        tokens.join(' '),
      );
    const likelyLabel = tokens.some((word) =>
      ['NOMBRE', 'APELLIDO', 'ESTUDIANTE', 'ALUMNO', 'CORREO', 'CEDULA', 'MATRICULA'].some(
        (label) => resembles(word, label),
      ),
    );
    const otherId = /@|\d{6,}/u.test(line.text);
    const possible = names.filter((n) =>
      n.tokens.some((t) => tokens.some((word) => resembles(word, t))),
    );
    // Handwriting is often split into several fragments. Use a partial
    // inscription only to suggest a mask. Never promote it to a match.
    const partial =
      tokens.join('').length >= 8 &&
      tokens.some(
        (t) =>
          t.length >= 3 && names.some((person) => person.tokens.some((name) => name.includes(t))),
      );
    if (!labelled && !likelyLabel && !otherId && !possible.length && !partial) continue;
    const region = line.region;
    if (
      !masks.some(
        (m) =>
          m.top <= region.top &&
          m.left <= region.left &&
          m.right >= region.right &&
          m.bottom >= region.bottom,
      )
    )
      masks.push(region);
    const clean = tokens
      .filter(
        (t) =>
          ![
            'NOMBRE',
            'NOMBRES',
            'Y',
            'APELLIDOS',
            'APELLIDO',
            'ALUMNO',
            'ALUMNA',
            'ESTUDIANTE',
          ].includes(t),
      )
      .sort();
    const exact = possible.filter(
      (n) => n.tokens.length >= 2 && n.tokens.join(' ') === clean.join(' '),
    );
    if (!exact.length || !Number.isFinite(line.confidence) || line.confidence < 75 || otherId)
      uncertain = true;
    for (const match of exact) matches.add(match.id);
  }
  const [id] = matches;
  const identity: PageIdentity =
    matches.size > 1
      ? { kind: 'ambiguous' }
      : id && !uncertain
        ? { kind: 'unique', id }
        : { kind: 'unread' };
  return { identity, masks };
}
