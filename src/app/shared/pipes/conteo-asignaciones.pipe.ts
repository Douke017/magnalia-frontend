import { Pipe, type PipeTransform } from '@angular/core';

@Pipe({
  name: 'conteoAsignaciones',
  pure: true,
})
export class ConteoAsignacionesPipe implements PipeTransform {
  transform(cantidad: number | null | undefined): string {
    const total = Math.max(0, Math.trunc(cantidad ?? 0));
    return total === 1
      ? '1 paralelo asignado'
      : `${total} paralelos asignados`;
  }
}
