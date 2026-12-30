import type { Signal } from '@preact/signals';
import { ChevronDown, ChevronUp, TriangleAlert } from 'lucide-preact';

import { plural } from '../../format';

type Props = { count: number; index: number; message: string | undefined; refused: Signal<string | undefined>; onGo: (direction: 1 | -1) => void };

const ICON = 14;
const STAY = { onMouseDown: (event: MouseEvent) => event.preventDefault() };

export function FailureBar({ count, index, message, refused, onGo }: Props) {
  const said = refused.value ?? message;
  if (count === 0 && said === undefined) return null;
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would draw a frame and a legend around one line
    <div class="sheet-failures" role="group" aria-label="Failures">
      <TriangleAlert size={ICON} aria-hidden="true" />
      {count > 0 && (
        <span class="sheet-count" role="status" aria-label="Failing">
          {index === -1 || refused.value !== undefined ? plural(count, 'failure') : `${(index + 1).toLocaleString()} of ${count.toLocaleString()}`}
        </span>
      )}
      {count > 0 && (
        <button type="button" {...STAY} class="btn btn-sm btn-square" aria-label="Previous failure" title="Previous failure" onClick={() => onGo(-1)}>
          <ChevronUp size={ICON} aria-hidden="true" />
        </button>
      )}
      {count > 0 && (
        <button type="button" {...STAY} class="btn btn-sm btn-square" aria-label="Next failure" title="Next failure" onClick={() => onGo(1)}>
          <ChevronDown size={ICON} aria-hidden="true" />
        </button>
      )}
      <span class="sheet-failure" role="status" aria-label="Failure">
        {said}
      </span>
    </div>
  );
}
