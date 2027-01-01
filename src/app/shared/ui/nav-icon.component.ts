import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

const paths: Record<string, string> = {
  sections: 'M3 4h7v7H3z M14 4h7v7h-7z M3 15h7v6H3z M14 15h7v6h-7z',
  'new-section': 'M12 5v14 M5 12h14 M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
  'section-detail':
    'M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2 M12 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0 M16 4a3.5 3.5 0 0 1 0 7 M18 14q4 1 4 6',
  exams: 'M8 5H4v16h16V5h-4 M8 3h8v4H8z M8 12h8 M8 16h5',
  estimacion: 'M4 20h16 M5 16v-4 M11 16V5 M17 16V9',
  observaciones:
    'M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H9l-5 4v-4H3V5a1 1 0 0 1 1-1 M8 9h8 M8 13h5',
  transcripcion: 'M4 5h9 M4 10h5 M4 15h3 M10 20l1-4 9-9 3 3-9 9z M18 9l3 3',
  paginas: 'M6 3h14v15H6z M3 7v14h13 M9 14l3-4 2 2 2-1 2 3 M10 7h1',
  referencia: 'M5 3h10l4 4v14H5z M14 3v5h5 M8 14l3 3 5-6',
  captura: 'M3 7h4l2-3h6l2 3h4v13H3z M16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  resoluciones: 'M7 3h13v14H7z M3 7v14h13 M10 8h7 M10 12h5',
  preview: 'M2 12Q12 -3 22 12Q12 27 2 12Z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  download: 'M12 3v12 M7 10l5 5 5-5 M4 16v4h16v-4',
  edit: 'M4 16l13-13 4 4-13 13-5 1z M14 6l4 4 M13 21h8',
  collapse: 'M14 6l-6 6 6 6',
};
@Component({
  selector: 'app-nav-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true' },
  styles:
    ':host {display:inline-flex;flex:none} svg{width:var(--icon-size,21px);height:var(--icon-size,21px)}',
  template:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path [attr.d]="path()"/></svg>',
})
export class NavIconComponent {
  readonly name = input.required<string>();
  protected readonly path = computed(() => paths[this.name()] ?? paths['referencia']);
}
