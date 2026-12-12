import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { MathExpressionComponent } from './math-expression.component';
import type { MathNode } from './math-expression';

type Fragment = Extract<MathNode, { value: string }>;
type Insertion = Exclude<MathNode['kind'], 'group' | 'table'>;

interface EditableFragment {
  readonly node: Fragment;
  readonly part: MathNode[];
  readonly label: string;
  readonly structure?: { readonly node: MathNode; readonly part: MathNode[] };
}

const partLabels = {
  fraction: ['Numerador', 'Denominador'],
  root: ['Radicando', 'Índice'],
  power: ['Base', 'Exponente'],
  subscript: ['Base', 'Subíndice'],
  limit: ['Límite', 'Variable y destino'],
  group: ['Grupo'],
};

function editableFragments(
  nodes: MathNode[],
  label = '',
  structure?: EditableFragment['structure'],
): EditableFragment[] {
  return nodes.flatMap((node): EditableFragment[] => {
    if ('value' in node) {
      return [
        {
          node,
          part: nodes,
          label: label || (node.kind === 'text' ? 'Texto' : 'Símbolos'),
          structure,
        },
      ];
    }
    if (node.kind === 'table') {
      return node.rows.flatMap(({ cells }, row) =>
        cells.flatMap((cell, column) =>
          editableFragments(
            cell,
            [label, `Fila ${row + 1}, columna ${column + 1}`].filter(Boolean).join(' · '),
            { node, part: nodes },
          ),
        ),
      );
    }
    return node.parts.flatMap((part, index) =>
      node.kind === 'limit' && index === 0
        ? []
        : editableFragments(
            part,
            [label, partLabels[node.kind][index]].filter(Boolean).join(' · '),
            { node, part: nodes },
          ),
    );
  });
}

@Component({
  selector: 'app-equation-editor',
  imports: [MathExpressionComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './equation-editor.component.html',
  styleUrl: './equation-editor.component.css',
})
export class EquationEditorComponent {
  readonly nodes = input.required<MathNode[]>();
  readonly disabled = input(false);
  readonly edited = output<void>();

  protected readonly tools: ReadonlyArray<{ kind: Insertion; label: string }> = [
    { kind: 'text', label: 'Texto' },
    { kind: 'math', label: 'Símbolos' },
    { kind: 'fraction', label: 'Fracción' },
    { kind: 'root', label: 'Raíz' },
    { kind: 'power', label: 'Potencia' },
    { kind: 'subscript', label: 'Subíndice' },
    { kind: 'limit', label: 'Límite' },
  ];
  protected readonly insertion = signal<Insertion>('math');
  private readonly injector = inject(Injector);
  private readonly editorInput = viewChild<ElementRef<HTMLInputElement>>('editorInput');
  private readonly insertButton = viewChild<ElementRef<HTMLButtonElement>>('insertButton');
  private readonly index = signal(0);
  private readonly revision = signal(0);
  protected readonly preview = computed(() => {
    this.revision();
    return [...this.nodes()];
  });
  protected readonly fragments = computed(() => {
    this.revision();
    return editableFragments(this.nodes());
  });
  protected readonly position = computed(() => Math.min(this.index(), this.fragments().length - 1));
  protected readonly active = computed(() => this.fragments()[this.position()]);

  focus(): void {
    (this.editorInput()?.nativeElement ?? this.insertButton()?.nativeElement)?.focus();
  }

  protected selectInsertion(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    const tool = this.tools.find((item) => item.kind === value);
    if (tool) this.insertion.set(tool.kind);
  }

  protected insert(): void {
    const kind = this.insertion();
    const slot = (value = ''): MathNode[] => [{ kind: 'math', value }];
    const node: MathNode =
      kind === 'math' || kind === 'text'
        ? { kind, value: '' }
        : {
            kind,
            parts: kind === 'root' ? [slot()] : [slot(kind === 'limit' ? 'lim' : ''), slot()],
          };
    const active = this.active();
    const part = active?.part ?? this.nodes();
    part.splice(active ? part.indexOf(active.node) + 1 : part.length, 0, node);
    this.index.set(this.position() + 1);
    this.update();
    this.focusAfterRender();
  }

  protected edit(event: Event): void {
    const fragment = this.active();
    if (!fragment) return;
    const field = event.target as HTMLInputElement;
    field.value = field.value.replaceAll('\\', '');
    fragment.node.value = field.value;
    this.update();
  }

  protected remove(removeStructure = false): void {
    const fragment = this.active();
    const target = removeStructure ? fragment?.structure : fragment;
    if (!target) return;
    const { part, node } = target;
    if (part !== this.nodes() && part.length === 1) {
      part[0] = { kind: 'math', value: '' };
    } else {
      part.splice(part.indexOf(node), 1);
    }
    this.index.set(Math.max(0, this.position()));
    this.update();
    this.focusAfterRender();
  }

  private focusAfterRender(): void {
    afterNextRender(() => this.focus(), { injector: this.injector });
  }

  protected navigate(event: KeyboardEvent): void {
    if (!event.altKey || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    this.move(event.key === 'ArrowLeft' ? -1 : 1);
  }

  protected move(direction: -1 | 1): void {
    const next = this.position() + direction;
    if (next < 0 || next >= this.fragments().length) return;
    this.index.set(next);
    this.focus();
  }

  private update(): void {
    this.revision.update((value) => value + 1);
    this.edited.emit();
  }
}
