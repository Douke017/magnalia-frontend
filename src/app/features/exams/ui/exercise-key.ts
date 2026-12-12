export function exerciseKey(exercise: string): string {
  // Keep in sync with exerciseKey in the Backend arithmetic comparator.
  const label = exercise
    .normalize('NFC')
    .trim()
    .toLowerCase()
    .replace(/^(?:ejercicio|problema|inciso)\s+/u, '');
  return /^(\d+[a-z]?(?:\.\d+[a-z]?)*)(?:$|\s*[.:)–—-]\s*|\s+)/u.exec(label)?.[1] ?? label;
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
