import type { HqTaskState } from './contract';

/** Visual state class shared by the barcode, legend and direction squares. */
export const stateClass = (state: HqTaskState): 'done' | 'active' | 'plan' | 'stuck' | 'wait' => {
  switch (state) {
    case 'done': return 'done';
    case 'in_progress': return 'active';
    case 'stalled': return 'stuck';
    case 'waiting': return 'wait';
    case 'planned': return 'plan';
  }
};

export const stateTitle: Record<HqTaskState, string> = {
  done: 'Готово', in_progress: 'В работе', stalled: 'Зависло', waiting: 'Жду', planned: 'В плане'
};
