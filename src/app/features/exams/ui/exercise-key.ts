export function exerciseKey(exercise: string): string {
  // Match exerciseIdentity in Backend. Original labels still identify evidence rows.
  const label = exercise
    .normalize('NFC')
    .trim()
    .toLowerCase()
    .replace(/^(?:ejercicio|problema|inciso)\s+/u, '');
  const subpart = /^(\d+(?:\.\d+)*)(?:\s*\(\s*([a-z])\s*\)|\.([a-z]))(?=$|[\s.:)–—-])/u.exec(label);
  if (subpart) return subpart[1] + (subpart[2] ?? subpart[3]);
  if (/^\d+(?:\.\d+)*\s*\(\s*(?:\?|[a-z]\s*\?|[a-z](?:\s*[/,]\s*[a-z])+)\s*\)/u.test(label)) {
    return label;
  }
  return /^(\d+[a-z]?(?:\.\d+[a-z]?)*)(?=$|[\s.:)–—-])/u.exec(label)?.[1] ?? label;
}

export function exerciseParent(key: string): string | undefined {
  return /^(\d+)(?=[a-z]$|[a-z]?\.\d)/u.exec(key)?.[1];
}

export function isUnidentifiedExercise(label: string): boolean {
  const value = label.trim();
  return !value || value.toLowerCase() === 'sin identificar' || /^[a-z][.):]?$/iu.test(value);
}

const exerciseOrder = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });

export function compareExerciseLabels(left: string, right: string): number {
  return (
    Number(isUnidentifiedExercise(left)) - Number(isUnidentifiedExercise(right)) ||
    exerciseOrder.compare(exerciseKey(left), exerciseKey(right))
  );
}

export function exerciseDisplayLabel(label: string): string {
  if (isUnidentifiedExercise(label)) return 'Sin identificar';
  const value = label.trim().replace(/^(?:ejercicio|problema|inciso)(?:\s+|$)/iu, '');
  return value ? 'Ejercicio ' + value : 'Ejercicio';
}
