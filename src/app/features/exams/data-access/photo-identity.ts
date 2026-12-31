import type { Mask } from './image-preprocessing.cpu';

export type Candidate = { id: string; nombre: string; correo?: string | null };
export type Reading = { text: string; confidence: number; region: Mask };
export type PageIdentity =
  { kind: 'unread' } | { kind: 'ambiguous' } | { kind: 'unique'; id: string };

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
  'ALGEBRA',
  'LINEAL',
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

const BODY_PROSE_WORDS = new Set([
  ...NON_NAME_HEADER_WORDS,
  'DEFINIDO',
  'APROXIMACION',
  'PLANO',
  'PARTE',
  'CASO',
  'ESTE',
  'ESTA',
  'COMO',
  'UNA',
  'NOS',
  'DICE',
  'QUE',
  'ENCUENTRA',
  'ENTONCES',
  'POR',
  'TANTO',
  'MATRIZ',
  'SISTEMA',
]);

const MIN_TWO_TOKEN_CONFIDENCE = 58;
const MIN_THREE_TOKEN_CONFIDENCE = 45;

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

// Each page contributes one set of possible enrollments. An empty set of
// hints means no evidence. Repetition can narrow a suggestion, never confirm it.
export function bookletEvidence(
  pages: readonly {
    identity: PageIdentity;
    studentHints?: readonly string[];
    corroboratingHint?: string;
  }[],
) {
  const identity = bookletIdentity(pages.map((page) => page.identity));
  const sources: number[] = [];
  let common: string[] | undefined;
  for (const [i, page] of pages.entries()) {
    const ids = page.identity.kind === 'unique' ? [page.identity.id] : page.studentHints;
    if (!ids?.length) continue;
    sources.push(i + 1);
    common = common ? common.filter((id) => ids.includes(id)) : [...new Set(ids)];
  }
  const conflict = common?.length === 0;
  // A close crop can support an existing suggestion, but cannot break a tie,
  // conflict with a stronger reading or become an enrollment by itself.
  const suggestion = identity.kind === 'unread' && common?.length === 1 ? common[0] : undefined;
  const additional = suggestion
    ? pages.filter((page) => !page.studentHints?.length && page.corroboratingHint === suggestion)
        .length
    : 0;
  return {
    identity: conflict ? { kind: 'ambiguous' as const } : identity,
    suggestion,
    supportingPages: sources.length + additional,
    conflicts: conflict && identity.kind !== 'unread' ? sources : [],
  };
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

export function isPossibleGivenName(word: string): boolean {
  const [token] = words(word);
  return (
    !!token &&
    token.length >= 3 &&
    !BODY_PROSE_WORDS.has(token) &&
    !isFormStopword(token) &&
    !/^(?:LIM|SEN|SIN|COS|TAN|COT|SEC|CSC|LOG|EXP|MAX|MIN)$/u.test(token)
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

function hasMathSyntax(text: string): boolean {
  return /[=+*/\\^<>[\]{}]|(?<=\S)\s*[-−]\s*\d/u.test(text);
}

function isHeaderRegion(region: Mask): boolean {
  return region.top < 0.16 && region.bottom <= 0.21;
}

function isTopMarginUnlistedName(text: string, tokens: readonly string[], region: Mask): boolean {
  if (region.top >= 0.145 || region.bottom > 0.185) return false;
  if (/[=+\-−*/\\^<>()[\]{}\d@]/u.test(text)) return false;
  const candidateWords = tokens.filter((t) => t.length >= 3 && !NON_NAME_HEADER_WORDS.has(t));
  return candidateWords.length >= 2;
}

interface PersonTokenMatch {
  readonly matched: boolean;
  readonly matchedCount: number;
}

function evaluatePersonTokens(
  cleanTokens: readonly string[],
  personTokens: readonly string[],
): PersonTokenMatch {
  const relevant = cleanTokens.filter((t) => !NON_NAME_HEADER_WORDS.has(t));
  if (relevant.length < 2 || personTokens.length < 2) {
    return { matched: false, matchedCount: 0 };
  }
  if (relevant.some((t) => t.length < 2)) {
    return { matched: false, matchedCount: 0 };
  }

  const usedPerson = new Set<number>();
  const usedClean = new Set<number>();
  let exactAnchors = 0;

  for (let cIdx = 0; cIdx < relevant.length; cIdx++) {
    const token = relevant[cIdx]!;
    const pIdx = personTokens.findIndex(
      (expected, idx) => !usedPerson.has(idx) && token === expected,
    );
    if (pIdx >= 0) {
      usedPerson.add(pIdx);
      usedClean.add(cIdx);
      if (token.length >= 3) exactAnchors++;
    }
  }

  for (let cIdx = 0; cIdx < relevant.length; cIdx++) {
    if (usedClean.has(cIdx)) continue;
    const token = relevant[cIdx]!;
    const pIdx = personTokens.findIndex(
      (expected, idx) => !usedPerson.has(idx) && resembles(token, expected),
    );
    if (pIdx >= 0) {
      usedPerson.add(pIdx);
      usedClean.add(cIdx);
    }
  }

  const matchedCount = usedPerson.size;
  if (matchedCount < 2) {
    return { matched: false, matchedCount };
  }
  if (exactAnchors === 0 && matchedCount < 3) {
    return { matched: false, matchedCount };
  }

  const unmatchedWords = relevant.filter((_, idx) => !usedClean.has(idx));
  if (unmatchedWords.some((t) => t.length < 3)) {
    return { matched: false, matchedCount };
  }

  const allowedExtra = matchedCount >= 3 ? 2 : exactAnchors >= 2 ? 1 : 0;
  if (unmatchedWords.length > allowedExtra) {
    return { matched: false, matchedCount };
  }

  return { matched: true, matchedCount };
}

function isCompatiblePartialGroup(
  cleanTokens: readonly string[],
  personTokens: readonly string[],
  acceptedLineTokens: ReadonlySet<string>,
): boolean {
  const relevant = cleanTokens.filter((t) => !NON_NAME_HEADER_WORDS.has(t));
  if (relevant.length === 0) return true;
  if (relevant.some((t) => t.length < 3)) return false;

  const matchesAcceptedOrPerson = (token: string): boolean =>
    personTokens.some((expected) => token === expected || resembles(token, expected)) ||
    acceptedLineTokens.has(token) ||
    [...acceptedLineTokens].some(
      (accepted) =>
        accepted.length >= 4 && (accepted.includes(token) || resembles(token, accepted)),
    );

  return relevant.every(matchesAcceptedOrPerson);
}

function synthesizeJoinedHeaderRows(lines: readonly Reading[]): Reading[] {
  const headerLines = lines
    .filter((line) => isHeaderRegion(line.region) && !hasMathSyntax(line.text))
    .sort((a, b) => a.region.left - b.region.left);

  if (headerLines.length < 2) return [];

  const visited = new Set<number>();
  const synthetic: Reading[] = [];

  for (let i = 0; i < headerLines.length; i++) {
    if (visited.has(i)) continue;
    const base = headerLines[i]!;
    const baseMidY = (base.region.top + base.region.bottom) / 2;
    const row: Reading[] = [base];
    visited.add(i);

    for (let j = i + 1; j < headerLines.length; j++) {
      if (visited.has(j)) continue;
      const next = headerLines[j]!;
      const nextMidY = (next.region.top + next.region.bottom) / 2;
      const last = row[row.length - 1]!;
      const sameRow = Math.abs(nextMidY - baseMidY) <= 0.03;
      const separatedHorizontally = next.region.left >= last.region.right - 0.04;
      if (sameRow && separatedHorizontally) {
        row.push(next);
        visited.add(j);
      }
    }

    if (row.length >= 2) {
      const validConfidences = row
        .map((item) => item.confidence)
        .filter((value) => Number.isFinite(value));
      const minConfidence =
        validConfidences.length === row.length ? Math.min(...validConfidences) : NaN;
      synthetic.push({
        text: row.map((item) => item.text).join(' '),
        confidence: minConfidence,
        region: {
          left: Math.min(...row.map((item) => item.region.left)),
          top: Math.min(...row.map((item) => item.region.top)),
          right: Math.max(...row.map((item) => item.region.right)),
          bottom: Math.max(...row.map((item) => item.region.bottom)),
        },
      });
    }
  }

  return synthetic;
}

export function checkIdentity(
  lines: readonly Reading[],
  roster: readonly Candidate[],
): { identity: PageIdentity; masks: Mask[] } {
  const names = roster.map((s) => ({ id: s.id, tokens: words(s.nombre).sort() }));
  const byId = new Map(names.map((n) => [n.id, n.tokens]));

  const matches = new Set<string>();
  const acceptedTokensById = new Map<string, Set<string>>();
  const masks: Mask[] = [];
  const unmatchedTokenGroups: Array<readonly string[]> = [];
  let hasUnverifiedIdentifier = false;

  const allReadings = [...lines, ...synthesizeJoinedHeaderRows(lines)];

  for (const line of allReadings) {
    const tokens = words(line.text);
    const inHeader = isHeaderRegion(line.region);
    const mathLine = hasMathSyntax(line.text);

    const labelled =
      /\b(NOMBRE[S]?|APELLIDOS?|ESTUDIANTE|ALUMN[OA]|CORREO|CEDULA|MATRICULA)\b/u.test(
        tokens.join(' '),
      );
    const likelyLabel =
      (inHeader || !mathLine) &&
      tokens.some((word) => IDENTITY_LABELS.some((label) => resembles(word, label)));
    const otherId = /@/u.test(line.text) || (!mathLine && /\b\d{6,}\b/u.test(line.text));

    const clean = tokens.filter((t) => !isFormStopword(t)).sort();
    const possible = mathLine
      ? []
      : names.filter((n) => n.tokens.some((t) => tokens.some((word) => resembles(word, t))));
    const bodyPersonMatch =
      !inHeader &&
      !mathLine &&
      !tokens.some((t) => BODY_PROSE_WORDS.has(t)) &&
      possible.some((n) => evaluatePersonTokens(clean, n.tokens).matched);

    const partialHeader =
      inHeader &&
      !mathLine &&
      tokens.join('').length >= 8 &&
      tokens.some(
        (t) =>
          t.length >= 3 && names.some((person) => person.tokens.some((name) => name.includes(t))),
      );
    const unlistedHeaderName = isTopMarginUnlistedName(line.text, tokens, line.region);

    const shouldInspect = inHeader
      ? labelled ||
        likelyLabel ||
        otherId ||
        possible.length > 0 ||
        partialHeader ||
        unlistedHeaderName
      : labelled || (likelyLabel && clean.length <= 5) || otherId || bodyPersonMatch;

    if (!shouldInspect) continue;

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

    const matched = Number.isFinite(line.confidence)
      ? possible.filter((n) => {
          const evaluation = evaluatePersonTokens(clean, n.tokens);
          if (!evaluation.matched) return false;
          const minConfidence =
            evaluation.matchedCount >= 3 ? MIN_THREE_TOKEN_CONFIDENCE : MIN_TWO_TOKEN_CONFIDENCE;
          return line.confidence >= minConfidence;
        })
      : [];

    if (matched.length > 0) {
      for (const match of matched) {
        matches.add(match.id);
        let accepted = acceptedTokensById.get(match.id);
        if (!accepted) {
          accepted = new Set<string>();
          acceptedTokensById.set(match.id, accepted);
        }
        for (const token of clean) {
          if (token.length >= 3) accepted.add(token);
        }
      }
    } else if (clean.length > 0) {
      unmatchedTokenGroups.push(clean);
    }
  }

  const [id] = matches;
  const personTokens = id ? byId.get(id) : undefined;
  const acceptedTokens = (id ? acceptedTokensById.get(id) : undefined) ?? new Set<string>();
  const compatiblePartials =
    personTokens !== undefined &&
    unmatchedTokenGroups.every((group) =>
      isCompatiblePartialGroup(group, personTokens, acceptedTokens),
    );

  const identity: PageIdentity =
    matches.size > 1
      ? { kind: 'ambiguous' }
      : id && !hasUnverifiedIdentifier && compatiblePartials
        ? { kind: 'unique', id }
        : { kind: 'unread' };
  return { identity, masks };
}
