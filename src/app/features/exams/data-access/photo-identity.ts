import type { Mask } from './image-preprocessing.cpu';

export type Candidate = { id: string; nombre: string; correo?: string | null };
export type Reading = { text: string; confidence: number; region: Mask };
export type PageIdentity =
  | { kind: 'unread' }
  | { kind: 'ambiguous' }
  | { kind: 'unique'; id: string };

const IDENTITY_LABELS = [
  'NOMBRE',
  'APELLIDO',
  'ESTUDIANTE',
  'ALUMNO',
  'CORREO',
  'CEDULA',
  'MATRICULA',
] as const;

const HEADER_FORM_STOPWORDS = new Set([
  'NOMBRE',
  'NOMBRES',
  'APELLIDO',
  'APELLIDOS',
  'ALUMNO',
  'ALUMNA',
  'ESTUDIANTE',
  'TEMA',
  'FECHA',
  'DIA',
  'MES',
  'ANO',
  'PARALELO',
  'GRUPO',
  'CURSO',
  'FILA',
  'HOJA',
  'PAGINA',
  'Y',
  'DE',
  'DEL',
  'LA',
]);

const NON_NAME_HEADER_WORDS = new Set([
  ...HEADER_FORM_STOPWORDS,
  'MATERIA',
  'ASIGNATURA',
  'CARRERA',
  'EXAMEN',
  'PARCIAL',
  'CALCULO',
  'NOTA',
  'HALLAR',
  'CALCULAR',
  'DEMOSTRAR',
  'DETERMINAR',
  'CONTINUA',
  'EXISTE',
  'LIMITE',
  'LIMITES',
  'VALOR',
  'PARA',
  'DONDE',
  'SEA',
  'FUNCION',
  'FUNCIONES',
  'DOMINIO',
  'EJERCICIO',
  'INCISO',
  'PROBLEMA',
  'SOLUCION',
]);

const MIN_HANDWRITING_CONFIDENCE = 58;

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

function resembles(token: string, expected: string): boolean {
  if (token === expected) return token.length >= 3;
  if (token.length === 4 && expected.length === 4) {
    let same = 0;
    for (let k = 0; k < 4; k++) {
      if (token[k] === expected[k]) same++;
    }
    return same >= 3;
  }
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

function isFormStopword(token: string): boolean {
  return (
    HEADER_FORM_STOPWORDS.has(token) || IDENTITY_LABELS.some((label) => resembles(token, label))
  );
}

function isTopMarginUnlistedName(text: string, tokens: readonly string[], region: Mask): boolean {
  if (region.top >= 0.1 || region.bottom > 0.15) return false;
  if (/[=+\-−*/\\^<>()[\]{}\d@]/u.test(text)) return false;
  const candidateWords = tokens.filter((t) => t.length >= 3 && !NON_NAME_HEADER_WORDS.has(t));
  return candidateWords.length >= 2;
}

function matchesPersonTokens(
  cleanTokens: readonly string[],
  personTokens: readonly string[],
): boolean {
  if (cleanTokens.length < 2 || personTokens.length < 2 || cleanTokens.length > personTokens.length)
    return false;
  if (cleanTokens.some((t) => t.length < 2)) return false;
  const hasExactAnchor = cleanTokens.some((t) => t.length >= 3 && personTokens.includes(t));
  if (!hasExactAnchor) return false;

  const used = new Set<number>();
  for (const token of cleanTokens) {
    const matchIndex = personTokens.findIndex(
      (expected, idx) => !used.has(idx) && (token === expected || resembles(token, expected)),
    );
    if (matchIndex < 0) return false;
    used.add(matchIndex);
  }
  return used.size >= 2;
}

function isSubsetOfPerson(
  cleanTokens: readonly string[],
  personTokens: readonly string[],
): boolean {
  return cleanTokens.every(
    (token) =>
      token.length >= 3 &&
      personTokens.some((expected) => token === expected || resembles(token, expected)),
  );
}

export function checkIdentity(
  lines: readonly Reading[],
  roster: readonly Candidate[],
): { identity: PageIdentity; masks: Mask[] } {
  const names = roster.map((s) => ({ id: s.id, tokens: words(s.nombre).sort() }));
  const byId = new Map(names.map((n) => [n.id, n.tokens]));

  const matches = new Set<string>();
  const masks: Mask[] = [];
  const unmatchedTokenGroups: Array<readonly string[]> = [];
  let hasUnverifiedIdentifier = false;

  for (const line of lines) {
    const tokens = words(line.text);
    const labelled =
      /\b(NOMBRE[S]?|APELLIDOS?|ESTUDIANTE|ALUMN[OA]|CORREO|CEDULA|MATRICULA)\b/u.test(
        tokens.join(' '),
      );
    const likelyLabel = tokens.some((word) =>
      IDENTITY_LABELS.some((label) => resembles(word, label)),
    );
    const otherId = /@|\d{6,}/u.test(line.text);
    const possible = names.filter((n) =>
      n.tokens.some((t) => tokens.some((word) => resembles(word, t))),
    );
    const partial =
      tokens.join('').length >= 8 &&
      tokens.some(
        (t) =>
          t.length >= 3 && names.some((person) => person.tokens.some((name) => name.includes(t))),
      );
    const unlistedHeaderName = isTopMarginUnlistedName(line.text, tokens, line.region);
    if (!labelled && !likelyLabel && !otherId && !possible.length && !partial && !unlistedHeaderName)
      continue;

    const region = line.region;
    if (
      !masks.some(
        (m) =>
          m.top <= region.top &&
          m.left <= region.left &&
          m.right >= region.right &&
          m.bottom >= region.bottom,
      )
    ) {
      masks.push(region);
    }

    if (otherId) {
      hasUnverifiedIdentifier = true;
      continue;
    }

    const clean = tokens.filter((t) => !isFormStopword(t)).sort();
    const confident = Number.isFinite(line.confidence) && line.confidence >= MIN_HANDWRITING_CONFIDENCE;
    const matched = confident
      ? possible.filter((n) => matchesPersonTokens(clean, n.tokens))
      : [];

    if (matched.length > 0) {
      for (const match of matched) matches.add(match.id);
    } else if (clean.length > 0) {
      unmatchedTokenGroups.push(clean);
    }
  }

  const [id] = matches;
  const personTokens = id ? byId.get(id) : undefined;
  const compatiblePartials =
    personTokens !== undefined &&
    unmatchedTokenGroups.every((group) => isSubsetOfPerson(group, personTokens));

  const identity: PageIdentity =
    matches.size > 1
      ? { kind: 'ambiguous' }
      : id && !hasUnverifiedIdentifier && compatiblePartials
        ? { kind: 'unique', id }
        : { kind: 'unread' };
  return { identity, masks };
}
