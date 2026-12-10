import { Pipe, type PipeTransform } from '@angular/core';

@Pipe({
  name: 'conteoAssignments',
  pure: true,
})
export class AssignmentCountPipe implements PipeTransform {
  transform(count: number | null | undefined): string {
    const total = Math.max(0, Math.trunc(count ?? 0));
    return total === 1
      ? '1 paralelo asignado'
      : `${total} paralelos asignados`;
  }
}
