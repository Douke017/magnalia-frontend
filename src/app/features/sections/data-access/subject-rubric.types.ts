import type {
  RubricaAsignaturaFase1 as SubjectRubric,
  VistaPreviaImpactoRubricaFase1 as SubjectRubricImpactPreview,
} from '../../../core/contracts/openapi.generated';

export type { SubjectRubric, SubjectRubricImpactPreview };

export interface EditableRubricCriterion {
  readonly draftKey: string;
  readonly id?: string;
  readonly grupoCodigo: string;
  readonly nombre: string;
  readonly descripcion: string;
  readonly activo: boolean;
}

export interface RubricCriterionFieldPatch {
  readonly grupoCodigo?: string;
  readonly nombre?: string;
  readonly descripcion?: string;
  readonly activo?: boolean;
}

export type RubricHistory =
  | { type: 'closed' | 'loading' | 'error' }
  | { type: 'ready'; versions: readonly SubjectRubric[] };

export type SubjectRubricLoadState =
  | { readonly type: 'loading' }
  | { readonly type: 'error'; readonly message: string }
  | { readonly type: 'loaded'; readonly rubric: SubjectRubric };

export type SubjectRubricPreviewState =
  | { readonly type: 'closed' }
  | { readonly type: 'loading' }
  | { readonly type: 'ready'; readonly impact: SubjectRubricImpactPreview }
  | { readonly type: 'error'; readonly message: string };

export type SubjectRubricSaveState =
  | { readonly type: 'idle' }
  | { readonly type: 'saving' }
  | {
      readonly type: 'saved';
      readonly message: string;
      readonly affectedCount: number;
    }
  | { readonly type: 'conflict'; readonly message: string }
  | { readonly type: 'error'; readonly message: string };
