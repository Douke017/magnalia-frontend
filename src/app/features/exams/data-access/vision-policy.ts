import { checkIdentity, type Reading, type Candidate, type PageIdentity } from './photo-identity';
import type { Mask } from './image-preprocessing.cpu';
import { edgeDistance } from './vision-regions';

export interface VisionDecision {
  identity: PageIdentity;
  masks: Mask[];
  suggestions: Mask[];
  review: boolean;
}

// A decoding score is a screening heuristic, not a calibrated probability.
const MIN_SCORE = 80;
function nameKey(text: string): string | null {
  const words =
    text
      .normalize('NFC')
      .toLocaleUpperCase('es')
      .match(/\p{L}+/gu) ?? [];
  if (words.length < 2) return null;
  return words.sort().join(' ');
}
function exactName(line: Reading): string | null {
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

// A detector rectangle includes context. Only a separate row with strong
// evidence can become an editable mask. Uncertain boxes stay in the editor.
export function decideVision(
  rows: readonly Reading[],
  detected: readonly Reading[],
  roster: readonly Candidate[],
): VisionDecision {
  const evidence = [...rows, ...detected];
  const checked = checkIdentity(evidence, roster);
  const keys = new Map(roster.map((person) => [person.id, nameKey(person.nombre)]));
  const names = new Set(keys.values());
  let identity: PageIdentity = checked.identity;
  if (identity.kind === 'unique') {
    const key = keys.get(identity.id);
    if (!key || !evidence.some((line) => exactName(line) === key)) identity = { kind: 'unread' };
  }
  const masks: Mask[] = [],
    suggestions: Mask[] = [];
  for (const line of evidence) {
    const r = line.region;
    const flagged = checked.masks.some((m) => covers(m, r));
    const plausibleName =
      edgeDistance(r) < 0.16 && nameKey(line.text) && !/[\d=+*/^]/u.test(line.text);
    if (!flagged && !plausibleName) continue;
    const key = exactName(line);
    const bounded = r.right - r.left <= 0.9 && r.bottom - r.top <= 0.085;
    if (
      flagged &&
      rows.includes(line) &&
      bounded &&
      ((key && names.has(key)) || isolatedField(line))
    ) {
      if (!masks.some((m) => covers(m, r))) masks.push(r);
    } else if (!suggestions.some((m) => covers(m, r))) suggestions.push(r);
  }
  const uncovered = suggestions.filter((s) => !masks.some((m) => covers(m, s)));
  return {
    identity,
    masks,
    suggestions: uncovered,
    review: !!uncovered.length || !masks.length || identity.kind !== 'unique',
  };
}
