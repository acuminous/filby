import { formatAgo, formatDateTime } from '../format';
import { flipTimeFormat, timeFormat } from '../times';

let held: HTMLElement | undefined;

function cellOf(target: EventTarget | null) {
  const element = target instanceof Element ? target : undefined;
  if (element?.closest('a, button:not(.moment)')) return undefined;
  const cell = element?.closest('td') ?? element?.closest('.moment');
  return cell instanceof HTMLElement && (cell.matches('.moment') || cell.querySelector('.moment')) ? cell : undefined;
}

function release() {
  if (held) delete held.dataset.held;
  held = undefined;
}

if (typeof document !== 'undefined') {
  document.addEventListener('click', (event) => {
    const cell = cellOf(event.target);
    if (!cell) return;
    release();
    held = cell;
    cell.dataset.held = '';
    flipTimeFormat();
  });
  document.addEventListener('mouseover', (event) => {
    if (held && !(event.target instanceof Node && held.contains(event.target))) release();
  });
}

export function Time({ iso }: { iso: string }) {
  return <time dateTime={iso}>{formatDateTime(iso)}</time>;
}

export function Moment({ iso, now = Date.now() }: { iso: string; now?: number }) {
  return (
    <button type="button" class={`moment ${timeFormat.value}`}>
      <time class="ago" dateTime={iso}>
        {formatAgo(iso, now)}
      </time>
      <span class="sep">{' · '}</span>
      <span class="exact">{formatDateTime(iso)}</span>
    </button>
  );
}
