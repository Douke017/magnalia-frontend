import { Pipe, type PipeTransform } from '@angular/core';

@Pipe({
  name: 'semesterLabel',
  pure: true,
})
export class SemesterLabelPipe implements PipeTransform {
  transform(period: string | null | undefined): string {
    if (typeof period !== 'string') {
      return '';
    }
    const clean = period.trim();
    if (!clean) {
      return '';
    }
    return /^semestre\b/i.test(clean) ? clean : `Semestre ${clean}`;
  }
}
