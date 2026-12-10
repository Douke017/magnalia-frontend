import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  computed,
  inject,
  signal,
  viewChildren,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { distinctUntilChanged, map } from 'rxjs';
import { QueryStateComponent } from '../../../../shared/ui/query-state/query-state.component';
import { BookletTrackingStore } from '../../data-access/booklet-tracking.store';
import {
  BOOKLET_STATUS_DISPLAY,
  type ReceivedPage,
} from '../../data-access/exams-contract.types';
import { ReviewObservationsPanelComponent } from '../../ui/review-observations-panel/review-observations-panel.component';
import { TranscriptionPanelComponent } from '../../ui/transcription-panel/transcription-panel.component';

interface PageView {
  readonly number: number;
  readonly typeLabel: string;
  readonly stateType: 'idle' | 'loading' | 'ready' | 'error';
  readonly url: string | null;
  readonly errorMessage: string | null;
}

@Component({
  selector: 'app-booklet-tracking-page',
  imports: [
    RouterLink,
    QueryStateComponent,
    TranscriptionPanelComponent,
    ReviewObservationsPanelComponent,
  ],
  providers: [BookletTrackingStore],
  templateUrl: './booklet-tracking-page.component.html',
  styleUrl: './booklet-tracking-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BookletTrackingPageComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly originals = viewChildren<ElementRef<HTMLElement>>('originalPage');
  protected readonly store = inject(BookletTrackingStore);

  protected readonly sectionId = signal('');
  protected readonly examId = signal('');
  protected readonly activePage = signal<number | null>(null);

  protected readonly compilationFailure = computed(() => {
    const detail = this.store.detail();
    return (
      detail.type === 'loaded' &&
      detail.booklet.estado === 'FALLIDO' &&
      detail.booklet.incidencia.some((item) => item.codigo === 'COMPILACION_FALLIDA')
    );
  });

  protected readonly linkExam = computed(() => [
    '/paralelos',
    this.sectionId(),
    'examenes',
    this.examId(),
  ]);

  protected readonly statusMetadata = computed(() => {
    const state = this.store.detail();
    if (state.type !== 'loaded') {
      return null;
    }
    return BOOKLET_STATUS_DISPLAY[state.booklet.estado];
  });

  protected readonly pageViews = computed<readonly PageView[]>(() => {
    const state = this.store.detail();
    if (state.type !== 'loaded') {
      return [];
    }
    const previews = this.store.pagesPreview();
    return [...state.booklet.paginas]
      .sort((a, b) => a.numero - b.numero)
      .map((page: ReceivedPage) => {
        const preview = previews[page.numero];
        return {
          number: page.numero,
          typeLabel: page.tipo === 'image/png' ? 'PNG' : 'JPEG',
          stateType: preview?.type ?? 'idle',
          url: preview?.type === 'ready' ? preview.url : null,
          errorMessage: preview?.type === 'error' ? preview.message : null,
        };
      });
  });

  ngOnInit(): void {
    this.route.paramMap
      .pipe(
        map((params) => ({
          sectionId: params.get('id') ?? '',
          examId: params.get('examenId') ?? '',
          bookletId: params.get('cuadernilloId') ?? '',
        })),
        distinctUntilChanged(
          (a, b) =>
            a.sectionId === b.sectionId &&
            a.examId === b.examId &&
            a.bookletId === b.bookletId,
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(({ sectionId, examId, bookletId }) => {
        this.sectionId.set(sectionId);
        this.examId.set(examId);
        this.activePage.set(null);
        this.store.load(sectionId, examId, bookletId);
      });
  }

  protected selectPage(number: number): void {
    const original = this.originals().find(
      ({ nativeElement }) => nativeElement.dataset['pagina'] === String(number),
    )?.nativeElement;
    if (original) {
      this.activePage.set(number);
      this.store.viewPage(number);
      original.focus({ preventScroll: true });
      original.scrollIntoView?.({ block: 'start' });
    }
  }
}
