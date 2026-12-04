import { Pipe, type PipeTransform } from '@angular/core';

@Pipe({
  name: 'etiquetaSemestre',
  pure: true,
})
export class EtiquetaSemestrePipe implements PipeTransform {
  transform(periodo: string | null | undefined): string {
    if (typeof periodo !== 'string') {
      return '';
    }
    const limpio = periodo.trim();
    if (!limpio) {
      return '';
    }
    return /^semestre\b/i.test(limpio) ? limpio : `Semestre ${limpio}`;
  }
}
