import type { Candidate, Reading } from './photo-identity';

type WordViews = readonly (readonly Reading[])[];

const MIN_WORD_SCORE = 70;

// Accentless vowels are common in handwriting. Keep ñ distinct from n.
function normalizeName(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\u0301/gu, '')
    .normalize('NFC')
    .toLocaleLowerCase('es')
    .trim();
}

// A suggestion alone cannot select a student or authorize a redaction.
export function suggestedStudents(groups: WordViews, roster: readonly Candidate[]): string[] {
  if (groups.length < 3 || groups.length > 6) return [];
  const words = groups.map((group) =>
    group
      .filter((line) => Number.isFinite(line.confidence) && line.confidence >= MIN_WORD_SCORE)
      .map((line) => normalizeName(line.text))
      .filter((w) => /^[a-zñü]{3,40}$/u.test(w)),
  );
  const distances = new Map<string, number[]>();
  function distancesTo(token: string) {
    const prev = distances.get(token);
    if (prev) return prev;
    const values = words.map((group) =>
      Math.min(Infinity, ...group.map((w) => distance(w, token))),
    );
    distances.set(token, values);
    return values;
  }
  function matches(person: Candidate) {
    const tokens = normalizeName(person.nombre)
      .split(/[\s'’.-]+/u)
      .filter((w) => /^[a-zñü]{3,40}$/u.test(w));
    if (tokens.length < 2 || tokens.length > 12) return false;
    const table = tokens.map(distancesTo);
    // Each observed word and each roster token can be used at most once.
    function walk(
      i: number,
      used: number,
      close: number,
      exact: number,
      long: boolean,
      similar: number,
    ): boolean {
      if (exact >= 2 || close >= 3 || (long && similar >= 2)) return true;
      if (i === tokens.length) return false;
      if (walk(i + 1, used, close, exact, long, similar)) return true;
      const len = tokens[i].length;
      return table[i].some((edits, j) => {
        if (used & (1 << j) || edits > Math.floor(len / 3)) return false;
        return walk(
          i + 1,
          used | (1 << j),
          close + Number(edits === 0 || (edits === 1 && len >= 4)),
          exact + Number(edits === 0),
          long || (edits === 0 && len >= 7),
          similar + Number(len >= 4),
        );
      });
    }
    return walk(0, 0, 0, 0, false, 0);
  }
  return roster.filter(matches).map((p) => p.id);
}

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 0; i < a.length; i++) {
    let diagonal = row[0];
    row[0] = i + 1;
    for (let j = 0; j < b.length; j++) {
      const previous = row[j + 1];
      row[j + 1] = Math.min(previous + 1, row[j] + 1, diagonal + Number(a[i] !== b[j]));
      diagonal = previous;
    }
  }
  return row[b.length];
}

// A name-shaped line may be protected even when its spelling is too
// uncertain for enrollment. Require a complete one-to-one alignment,
// an exact anchor and independent geometric isolation from the worker.
export function matchesEntireHeader(groups: WordViews, student: Candidate): boolean {
  const tokens = normalizeName(student.nombre).split(/\s+/u);
  if (
    groups.length < 3 ||
    groups.length > 6 ||
    tokens.length !== groups.length ||
    tokens.some((token) => !/^[a-zñü]{4,40}$/u.test(token))
  )
    return false;

  const letters = tokens.reduce((n, t) => n + t.length, 0);
  const costs: number[][] = [];
  for (const group of groups) {
    if (group.length !== 2 || group.some((v) => !/^[a-zñü]{3,40}$/u.test(normalizeName(v.text))))
      return false;
    const views = group
      .filter((v) => Number.isFinite(v.confidence) && v.confidence >= MIN_WORD_SCORE)
      .map((v) => normalizeName(v.text));
    if (!views.length) return false;
    costs.push(tokens.map((t) => Math.min(...views.map((v) => distance(v, t)))));
  }
  // At most six words. Limit errors both per word and across the full line.
  function align(i: number, used: number, edits: number, anchor: boolean): boolean {
    if (edits * 4 > letters) return false;
    if (i === groups.length) return anchor;
    return costs[i].some(
      (cost, j) =>
        !(used & (1 << j)) &&
        cost * 2 <= tokens[j].length &&
        align(
          i + 1,
          used | (1 << j),
          edits + cost,
          anchor || (cost === 0 && tokens[j].length >= 5),
        ),
    );
  }
  return align(0, 0, 0, false);
}

// A mixed line may contain both a name and a formula. This signal is
// advisory only. Never remove digits or operators to obtain a match.
export function needsHeaderReview(groups: WordViews): boolean {
  return (
    groups.filter((group) =>
      group.some(
        (view) =>
          Number.isFinite(view.confidence) &&
          view.confidence >= MIN_WORD_SCORE &&
          /^[a-zñü]{4,40}$/u.test(normalizeName(view.text)),
      ),
    ).length >= 2
  );
}
