import {
  checkIdentity,
  isPossibleGivenName,
  type Reading,
  type Candidate,
  type PageIdentity,
} from './photo-identity';
import { paintRegions, type Mask } from './image-preprocessing.cpu';
import type { VisionReading } from './vision-protocol';
import { edgeDistance } from './vision-regions';

export interface VisionDecision {
  identity: PageIdentity;
  masks: Mask[];
  nameRegions: Mask[];
  suggestions: Mask[];
  review: boolean;
}

// A decoding score is a screening heuristic, not a calibrated probability.
const MIN_SCORE = 80;
function nameKey(text: string): string[] | null {
  const words =
    text
      .normalize('NFC')
      .toLocaleUpperCase('es')
      .match(/\p{L}+/gu) ?? [];
  if (words.length < 2) return null;
  return words;
}
function readingKey(line: Reading): string[] | null {
  if (
    !Number.isFinite(line.confidence) ||
    line.confidence < MIN_SCORE ||
    /[^\p{L}\p{M}\s:.,'’-]/u.test(line.text)
  )
    return null;
  return nameKey(
    line.text.replace(/^\s*(?:nombres?|apellidos?|alumn[oa]|estudiante)\s*:\s*/iu, ''),
  );
}
function oneEdit(a: string, b: string): boolean {
  if (a.length > b.length) return oneEdit(b, a);
  if (a.length < 3 || b.length - a.length > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return a.slice(i + Number(a.length === b.length)) === b.slice(i + 1);
}

// Partial matches from the general identity check cannot authorize a mask.
// For longer names require two complete anchors and account for every word,
// allowing at most two single-character OCR errors in separate words.
function fullNameMatches(words: string[], recorded: string[], atEdge: boolean): boolean {
  if (words.length === recorded.length) {
    if ([...words].sort().join(' ') === [...recorded].sort().join(' ')) return true;
    return closeName(words, recorded, 2);
  }
  // A roster may omit a middle name. Keep the first and last written words
  // and require all enrolled tokens, two exact anchors and at most one typo.
  if (!atEdge || recorded.length < 3 || words.length !== recorded.length + 1) return false;
  return words.some(
    (word, i) =>
      i > 0 &&
      i < words.length - 1 &&
      isPossibleGivenName(word) &&
      closeName(
        words.filter((_, j) => j !== i),
        recorded,
        1,
      ),
  );
}
function closeName(words: string[], recorded: string[], maxErrors: number): boolean {
  if (words.length < 3) return false;
  const normalize = (token: string) =>
    token
      .normalize('NFD')
      .replace(/\u0301/gu, '')
      .normalize('NFC');
  const actual = words.map(normalize);
  const remaining = recorded.map(normalize);
  const missed: string[] = [];
  let anchors = 0;
  for (const word of actual) {
    const index = remaining.indexOf(word);
    if (index < 0) missed.push(word);
    else {
      remaining.splice(index, 1);
      if (word.length >= 4) anchors++;
    }
  }
  if (anchors < 2 || missed.length > maxErrors) return false;
  if (!missed.length) return true;
  if (missed.length === 1) return oneEdit(missed[0], remaining[0]);
  return (
    (oneEdit(missed[0], remaining[0]) && oneEdit(missed[1], remaining[1])) ||
    (oneEdit(missed[0], remaining[1]) && oneEdit(missed[1], remaining[0]))
  );
}

// Accept only standalone personal fields. Missing OCR operators can leave
// digits or superscripts next to the name, even in a high-scoring line.
function isolatedField(line: Reading): boolean {
  if (!Number.isFinite(line.confidence) || line.confidence < MIN_SCORE) return false;
  const text = line.text.trim();
  return (
    /^(?:nombres?|apellidos?|alumn[oa]|estudiante)\s*:[\p{L}\p{M}\s.,'’-]*$/iu.test(text) ||
    /^correo\s*:\s*[\w.+-]+@[\w.-]+$/iu.test(text) ||
    /^(?:c[eé]dula|matr[ií]cula)\s*:\s*\d{5,15}$/iu.test(text)
  );
}

function covers(a: Mask, b: Mask): boolean {
  return a.left <= b.left && a.right >= b.right && a.top <= b.top && a.bottom >= b.bottom;
}

export function hasExposedName(names: readonly Mask[], masks: readonly Mask[]): boolean {
  const painted = paintRegions(masks);
  return paintRegions(names).some((name) => !painted.some((mask) => covers(mask, name)));
}

// A detector rectangle includes context. Only a separate row with strong
// evidence can become an editable mask. Uncertain boxes stay in the editor.
export function decideVision(
  rows: readonly Reading[],
  detected: readonly VisionReading[],
  roster: readonly Candidate[],
): VisionDecision {
  const evidence: VisionReading[] = [...rows, ...detected];
  const checked = checkIdentity(evidence, roster);
  const keys = roster.map((person) => ({ id: person.id, key: nameKey(person.nombre) }));
  const extraGivenName = new Set<VisionReading>();
  const matches = new Map(
    evidence.map((line) => {
      const read = readingKey(line);
      const candidates = read
        ? keys.filter(
            (p) => p.key && fullNameMatches(read, p.key, edgeDistance(line.region) < 0.16),
          )
        : [];
      if (read && candidates.some((p) => p.key && read.length > p.key.length))
        extraGivenName.add(line);
      return [line, candidates.map((p) => p.id)];
    }),
  );
  const candidates = new Set([...matches.values()].flat());
  let identity: PageIdentity = checked.identity;
  // A noisy edge-to-edge projection can duplicate a more precise detector
  // reading. Never discard a competing identity or a separate identifier.
  if (identity.kind === 'unread' && candidates.size === 1) {
    const localized = detected.filter((line) => line.inkBand && matches.get(line)?.length);
    const distinct = evidence.filter((line) => {
      const r = line.region;
      if (
        !rows.includes(line) ||
        line.confidence >= MIN_SCORE ||
        r.right - r.left <= 0.9 ||
        /[@\d]/u.test(line.text)
      )
        return true;
      return !localized.some((other) => {
        const box = other.region;
        const mid = (box.top + box.bottom) / 2;
        return r.left <= box.left && r.right >= box.right && r.top <= mid && mid <= r.bottom;
      });
    });
    if (distinct.length < evidence.length) identity = checkIdentity(distinct, roster).identity;
    // An extra handwritten word can defeat the generic partial-name rule.
    // Only use the complete roster match if no independent identifier conflicts.
    if (identity.kind === 'unread' && extraGivenName.size) {
      const other = distinct.filter((line) => !extraGivenName.has(line));
      const [id] = candidates;
      if (id && !checkIdentity(other, roster).masks.length) identity = { kind: 'unique', id };
    }
  }
  if (candidates.size > 1) identity = { kind: 'ambiguous' };
  else if (identity.kind === 'unique' && !candidates.has(identity.id))
    identity = { kind: 'unread' };
  const nameRegions: Mask[] = [];
  const masks: Mask[] = [],
    suggestions: Mask[] = [];
  for (const line of evidence) {
    const r = line.region;
    const flagged = checked.masks.some((m) => covers(m, r));
    const plausibleName =
      edgeDistance(r) < 0.16 && nameKey(line.text) && !/[\d=+*/^]/u.test(line.text);
    const fullName = !!matches.get(line)?.length;
    if (!flagged && !plausibleName && !fullName) continue;
    const bounded = r.right - r.left <= 0.9 && r.bottom - r.top <= 0.085;
    const target = line.inkBand ?? (rows.includes(line) ? r : undefined);
    if (fullName) nameRegions.push(target ?? r);
    if (
      target &&
      bounded &&
      (fullName || (flagged && rows.includes(line) && isolatedField(line)))
    ) {
      if (hasExposedName([target], masks)) masks.push(target);
    } else if (!suggestions.some((m) => covers(m, r))) suggestions.push(r);
  }
  const uncovered = suggestions.filter((s) => hasExposedName([s], masks));
  return {
    identity,
    masks,
    nameRegions,
    suggestions: uncovered,
    review: !!uncovered.length || !masks.length || identity.kind !== 'unique',
  };
}
