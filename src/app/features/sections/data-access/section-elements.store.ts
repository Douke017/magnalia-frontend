import { Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { EMPTY, Subject, catchError, exhaustMap, filter, switchMap, takeUntil, tap } from 'rxjs';
import { AuthSessionStore } from '../../../core/auth/auth-session.store';
import type { ElementoFase1 as Phase1Element } from '../../../core/contracts/openapi.generated';
import { readHttpError } from '../../../core/http/http-error.util';
import { SectionsApiService } from './sections-api.service';

export const MIN_COMPETENCY_ELEMENTS = 3;
export const MAX_COMPETENCY_ELEMENTS = 4;

export type ElementListState =
  | { readonly type: 'loading' }
  | { readonly type: 'empty' }
  | { readonly type: 'error'; readonly message: string }
  | { readonly type: 'loaded'; readonly elements: readonly Phase1Element[] };

export type ElementCreationState =
  | { readonly type: 'idle' }
  | { readonly type: 'saving'; readonly draftId: number }
  | {
      readonly type: 'saved';
      readonly draftId: number | null;
      readonly message: string;
      readonly submittedValue: string;
    }
  | {
      readonly type: 'error';
      readonly draftId: number | null;
      readonly message: string;
    };

@Injectable()
export class SectionElementsStore {
  private readonly api = inject(SectionsApiService);
  private readonly authStore = inject(AuthSessionStore);

  private readonly load$ = new Subject<{
    readonly sectionId: string;
    readonly keepCurrentList: boolean;
  }>();
  private readonly create$ = new Subject<{
    readonly sectionId: string;
    readonly draftId: number;
    readonly rawValue: string;
    readonly name: string;
  }>();
  private readonly delete$ = new Subject<{
    readonly sectionId: string;
    readonly elementId: string;
    readonly name: string;
  }>();

  private readonly _state = signal<ElementListState>({ type: 'loading' });
  private readonly _creation = signal<ElementCreationState>({ type: 'idle' });
  private readonly _deletingId = signal<string | null>(null);
  private readonly _refreshError = signal<string | null>(null);
  private readonly logout$ = toObservable(this.authStore.hideAcademicContent).pipe(filter(Boolean));
  private currentSectionId = '';

  readonly state = this._state.asReadonly();
  readonly creation = this._creation.asReadonly();
  readonly deletingId = this._deletingId.asReadonly();
  readonly refreshError = this._refreshError.asReadonly();
  readonly totalElements = computed(() => {
    const current = this._state();
    return current.type === 'loaded' ? current.elements.length : 0;
  });
  readonly atCapacity = computed(
    () => this.totalElements() >= MAX_COMPETENCY_ELEMENTS,
  );

  constructor() {
    this.load$
      .pipe(
        switchMap(({ sectionId, keepCurrentList }) => {
          if (this.authStore.hideAcademicContent()) {
            return EMPTY;
          }
          const trimmedId = sectionId.trim();
          if (trimmedId !== this.currentSectionId) {
            this._creation.set({ type: 'idle' });
            this._deletingId.set(null);
          }
          this._refreshError.set(null);
          this.currentSectionId = trimmedId;
          if (!trimmedId) {
            this._state.set({ type: 'empty' });
            return EMPTY;
          }

          if (!keepCurrentList) {
            this._state.set({ type: 'loading' });
          }

          return this.api.listElements(trimmedId).pipe(
            takeUntil(this.logout$),
            tap((elements) => {
              if (elements.length === 0) {
                this._state.set({ type: 'empty' });
                return;
              }
              this._state.set({ type: 'loaded', elements });
            }),
            catchError((err: unknown) => {
              const errorHttp = readHttpError(err);
              if (errorHttp.status === 401) {
                this.authStore.redirectOnUnauthorized();
                return EMPTY;
              }
              const currentState = this._state().type;
              if (
                keepCurrentList &&
                (currentState === 'loaded' || currentState === 'empty')
              ) {
                this._refreshError.set(
                  'No se pudo actualizar la lista de elementos. Puedes reintentar la lectura sin volver a guardar.',
                );
                return EMPTY;
              }
              this._state.set({
                type: 'error',
                message:
                  errorHttp.message ??
                  'No se pudieron cargar los elementos de competencia de este paralelo.',
              });
              return EMPTY;
            }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();

    this.create$
      .pipe(
        exhaustMap(({ sectionId, draftId, rawValue, name }) => {
          if (this.authStore.hideAcademicContent()) {
            return EMPTY;
          }
          this._creation.set({ type: 'saving', draftId });
          return this.api.createElement(sectionId, { nombre: name }).pipe(
            takeUntil(this.logout$),
            tap((created) => {
              if (sectionId !== this.currentSectionId) {
                return;
              }
              const current = this._state();
              const currentList =
                current.type === 'loaded' ? current.elements : [];
              const alreadyExists = currentList.some(
                (item) => item.id === created.id,
              );

              if (!alreadyExists) {
                this._state.set({
                  type: 'loaded',
                  elements: [...currentList, created],
                });
              }

              this._creation.set({
                type: 'saved',
                draftId,
                submittedValue: rawValue,
                message: alreadyExists
                  ? `El elemento «${created.nombre}» ya estaba registrado en este paralelo.`
                  : `Se registró el elemento «${created.nombre}».`,
              });

              this.load$.next({
                sectionId,
                keepCurrentList: true,
              });
            }),
            catchError((err: unknown) => {
              const errorHttp = readHttpError(err);
              if (errorHttp.status === 401) {
                this.authStore.redirectOnUnauthorized();
                return EMPTY;
              }
              this._creation.set({
                type: 'error',
                draftId,
                message:
                  errorHttp.message ??
                  'No se pudo guardar el elemento. Intenta nuevamente.',
              });
              return EMPTY;
            }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();

    this.delete$
      .pipe(
        exhaustMap(({ sectionId, elementId, name }) => {
          if (this.authStore.hideAcademicContent()) {
            return EMPTY;
          }
          this._deletingId.set(elementId);
          return this.api.deleteElement(sectionId, elementId).pipe(
            takeUntil(this.logout$),
            tap(() => {
              if (sectionId === this.currentSectionId) {
                const current = this._state();
                if (current.type === 'loaded') {
                  const remaining = current.elements.filter(
                    (item) => item.id !== elementId,
                  );
                  this._state.set(
                    remaining.length === 0
                      ? { type: 'empty' }
                      : { type: 'loaded', elements: remaining },
                  );
                }
                this._creation.set({
                  type: 'saved',
                  draftId: null,
                  submittedValue: '',
                  message: `Se quitó el elemento «${name}».`,
                });
              }
              this._deletingId.set(null);
              if (sectionId === this.currentSectionId) {
                this.load$.next({
                  sectionId,
                  keepCurrentList: true,
                });
              }
            }),
            catchError((err: unknown) => {
              this._deletingId.set(null);
              const errorHttp = readHttpError(err);
              if (errorHttp.status === 401) {
                this.authStore.redirectOnUnauthorized();
                return EMPTY;
              }
              this._creation.set({
                type: 'error',
                draftId: null,
                message:
                  errorHttp.message ??
                  'No se pudo quitar el elemento. Intenta nuevamente.',
              });
              return EMPTY;
            }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe();
  }

  load(sectionId: string): void {
    this.load$.next({ sectionId, keepCurrentList: false });
  }

  retry(): void {
    const currentState = this._state().type;
    this.load$.next({
      sectionId: this.currentSectionId,
      keepCurrentList:
        currentState === 'loaded' || currentState === 'empty',
    });
  }

  add(draftId: number, rawValue: string): void {
    const name = rawValue.trim();
    if (!name || !this.currentSectionId || this._deletingId() !== null) {
      return;
    }
    if (this.totalElements() >= MAX_COMPETENCY_ELEMENTS) {
      this._creation.set({
        type: 'error',
        draftId,
        message: `Este paralelo ya alcanzó el máximo de ${MAX_COMPETENCY_ELEMENTS} elementos de competencia.`,
      });
      return;
    }
    this.create$.next({
      sectionId: this.currentSectionId,
      draftId,
      rawValue,
      name,
    });
  }

  delete(element: Phase1Element): void {
    if (
      !this.currentSectionId ||
      this._deletingId() !== null ||
      this._creation().type === 'saving'
    ) {
      return;
    }
    this.delete$.next({
      sectionId: this.currentSectionId,
      elementId: element.id,
      name: element.nombre,
    });
  }

  clearStateCreation(): void {
    if (this._creation().type === 'error' || this._creation().type === 'saved') {
      this._creation.set({ type: 'idle' });
    }
  }
}
