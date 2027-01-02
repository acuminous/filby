import type { Signal } from '@preact/signals';
import { ChevronDown, ChevronUp, TriangleAlert } from 'lucide-preact';

import { plural } from '../../format';
import type { Failure } from '../values';

type Props = { count: number; index: number; failure: Failure | undefined; design: string | undefined; refused: Signal<string | undefined>; onGo: (direction: 1 | -1) => void };

const ICON = 14;
const STAY = { onMouseDown: (event: MouseEvent) => event.preventDefault() };

export function FailureBar({ count, index, failure, design, refused, onGo }: Props) {
  const lines = refused.value !== undefined ? [{ message: refused.value }] : failure ? (failure.lines ?? [failure]) : [];
  if (count === 0 && lines.length === 0) return null;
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
        {lines.map(({ message, check }, line) => [
          line > 0 && '\n',
          check !== undefined && design !== undefined ? (
            <a class="link" href={design}>
              {message}
            </a>
          ) : (
            message
          ),
        ])}
      </span>
    </div>
  );
}
