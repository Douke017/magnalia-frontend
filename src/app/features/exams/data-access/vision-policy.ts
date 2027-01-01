import {
  checkIdentity,
  isPossibleGivenName,
  type Reading,
  type Candidate,
  type PageIdentity,
} from './photo-identity';
import { paintRegions, type Mask } from './image-preprocessing.cpu';
import { MIN_NAME_SCORE, type VisionReading } from './vision-protocol';
import { edgeDistance } from './vision-regions';

export interface VisionDecision {
  identity: PageIdentity;
  masks: Mask[];
  nameRegions: Mask[];
  possibleNameRegions: Mask[];
  suggestions: Mask[];
  review: boolean;
}

function nameKey(text: string): string[] | null {
  const words =
    text
      .normalize('NFC')
      .toLocaleUpperCase('es')
      .match(/\p{L}+/gu) ?? [];
  if (words.length < 2) return null;
  return words;
}
function readingKey(line: Reading, minimum = MIN_NAME_SCORE): string[] | null {
  if (
    !Number.isFinite(line.confidence) ||
    line.confidence < minimum ||
    /[^\p{L}\p{M}\s:.,'’-]/u.test(line.text)
  )
    return null;
  return nameKey(
    line.text.replace(/^\s*(?:nombres?|apellidos?|alumn[oa]|estudiante)\s*:\s*/iu, ''),
  );
}

// Lower confidence is enough to ask for review, never to enroll or mask.
function needsNameReview(line: Reading): boolean {
  if (line.region.top > 0.12) return false;
  const text = line.text.normalize('NFC').replace(/(\p{L})['’-](?=\p{L})/gu, '$1');
  if (!/^[\p{L}\p{M}\s.,]+$/u.test(text)) return false;
  const words = readingKey({ ...line, text }, 70);
  if (!words || words.length > 6) return false;
  const names = words.filter(
    (word, index) =>
      index === 0 || index === words.length - 1 || !['DE', 'DEL', 'LA'].includes(word),
  );
  return names.length >= 2 && names.length <= 4 && names.every(isPossibleGivenName);
}

function oneEdit(a: string, b: string): boolean {
  if (a.length > b.length) return oneEdit(b, a);
  if (a.length < 3 || b.length - a.length > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return a.slice(i + Number(a.length === b.length)) === b.slice(i + 1);
}

// Preserve every roster word. The privacy decision tolerates small errors,
// whereas enrollment requires exact spelling, including ñ and accents.
function fullNameMatches(
  words: string[],
  recorded: string[],
  atEdge: boolean,
  purpose: 'privacy' | 'enrollment' = 'privacy',
): boolean {
  const exact = (tokens: string[]) =>
    [...tokens].sort().join(' ') === [...recorded].sort().join(' ');
  if (words.length === recorded.length)
    return exact(words) || (purpose === 'privacy' && closeName(words, recorded, 2));
  // A roster may omit a middle name. Do not drop either end of the line.
  if (!atEdge || recorded.length < 3 || words.length !== recorded.length + 1) return false;
  return words.some((word, i) => {
    if (!i || i === words.length - 1 || !isPossibleGivenName(word)) return false;
    const rest = words.filter((_, j) => j !== i);
    return purpose === 'enrollment' ? exact(rest) : closeName(rest, recorded, 1);
  });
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
  if (!Number.isFinite(line.confidence) || line.confidence < MIN_NAME_SCORE) return false;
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

// A previous enrollment can corroborate an isolated, lower-scoring line.
// Account for every word and allow at most one typo with two exact anchors.
// Never derive a fresh enrollment from the previous one.
export function repeatedNameBand(
  rows: readonly Reading[],
  detected: readonly VisionReading[],
  roster: readonly Candidate[],
  previousId: string,
): VisionReading | undefined {
  const previous = roster.find((person) => person.id === previousId);
  const expected = previous && nameKey(previous.nombre);
  if (!expected || expected.filter((word) => word.length >= 3).length < 2) return;
  const key = [...expected].sort().join(' ');
  const matches = detected.filter((line) => {
    const r = line.region;
    const words = readingKey(line, 70);
    if (!words || words.length !== expected.length) return false;
    if (words.sort().join(' ') !== key && !closeName(words, expected, 1)) return false;
    return (
      line.inkBand &&
      r.bottom <= 0.18 &&
      r.bottom - r.top <= 0.085 &&
      r.right - r.left <= 0.9 &&
      line.confidence < MIN_NAME_SCORE
    );
  });
  if (matches.length !== 1) return;
  const { identity } = checkIdentity([...rows, ...detected], roster);
  return identity.kind === 'unique' && identity.id === previousId ? matches[0] : undefined;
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
        line.confidence >= MIN_NAME_SCORE ||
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
  const possibleNameRegions: Mask[] = [];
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
    let suggestion: Mask = r;
    if (fullName) nameRegions.push(target ?? r);
    // A plausible unlisted name warrants review, never automatic erasure.
    else if (bounded && needsNameReview(line)) {
      suggestion = target ?? r;
      possibleNameRegions.push(suggestion);
    }
    if (
      target &&
      bounded &&
      (fullName || (flagged && rows.includes(line) && isolatedField(line)))
    ) {
      if (hasExposedName([target], masks)) masks.push(target);
    } else if (hasExposedName([suggestion], suggestions)) {
      // The row reader and detector can find the same line in either order.
      // Remove only fully covered shapes, including every strip of a contour.
      for (let i = suggestions.length - 1; i >= 0; i--) {
        if (!hasExposedName([suggestions[i]], [suggestion])) suggestions.splice(i, 1);
      }
      suggestions.push(suggestion);
    }
  }
  const uncovered = suggestions.filter((s) => hasExposedName([s], masks));
  return {
    identity,
    masks,
    nameRegions,
    possibleNameRegions,
    suggestions: uncovered,
    review: !!uncovered.length || !masks.length || identity.kind !== 'unique',
  };
}

// The privacy decision can locate a name despite OCR errors. Never forward
// that approximate match as an automatic enrollment to the capture panel.
export function decidePage(
  rows: readonly Reading[],
  detected: readonly VisionReading[],
  roster: readonly Candidate[],
): VisionDecision & { studentHints?: string[] } {
  const decision = decideVision(rows, detected, roster);
  if (decision.identity.kind !== 'unique') return decision;
  const { id } = decision.identity;
  const candidate = roster.find((person) => person.id === id);
  const recorded = candidate && nameKey(candidate.nombre);
  if (
    recorded &&
    [...rows, ...detected].some((line) => {
      const words = readingKey(line);
      return (
        words && fullNameMatches(words, recorded, edgeDistance(line.region) < 0.16, 'enrollment')
      );
    })
  )
    return decision;
  return { ...decision, identity: { kind: 'unread' }, studentHints: [id], review: true };
}
