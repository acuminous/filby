import { useLayoutEffect, useRef } from 'preact/hooks';

import { formatAgo, formatDateTime } from '../format';
import { flipTimeFormat, timeFormat } from '../times';

export function Time({ iso }: { iso: string }) {
  return <time dateTime={iso}>{formatDateTime(iso)}</time>;
}

export function Moment({ iso, now = Date.now() }: { iso: string; now?: number }) {
  const shown = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const cell = shown.current?.closest('td') ?? shown.current;
    if (!cell) return;
    const flip = () => {
      cell.dataset.held = '';
      flipTimeFormat();
    };
    const release = () => delete cell.dataset.held;
    cell.addEventListener('click', flip);
    cell.addEventListener('mouseleave', release);
    return () => {
      cell.removeEventListener('click', flip);
      cell.removeEventListener('mouseleave', release);
    };
  }, []);
  return (
    <button ref={shown} type="button" class={`moment ${timeFormat.value}`}>
      <time class="ago" dateTime={iso}>
        {formatAgo(iso, now)}
      </time>
      <span class="sep">{' · '}</span>
      <span class="exact">{formatDateTime(iso)}</span>
    </button>
  );
}
