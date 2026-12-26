import { ChevronLeft, ChevronRight } from 'lucide-preact';

import { plural } from '../format';
import { useQuery } from '../hooks';
import type { ProjectionPaging } from '../types';

type Props = { paging: ProjectionPaging | null; page: number; size: number | undefined; total: number; prev: boolean; next: boolean; more?: boolean; noun?: string; always?: boolean; onPage: (page: number) => void; onSize: (size: number | undefined) => void };

export function Paging({ paging, page, size, total, prev, next, more, noun, always, onPage, onSize }: Props) {
  const chosen = useQuery().has('fby_page_size');
  if (!prev && !next && !chosen && !always) return noun && total > 0 ? <div class="pager">{plural(total, noun)}</div> : null;
  const before = size === undefined ? (page === 1 ? 0 : total) : (page - 1) * size;
  const last = Math.min(total, size === undefined ? total : before + size);
  const changeSize = (event: Event) => {
    const value = (event.currentTarget as HTMLInputElement).valueAsNumber;
    onSize(Number.isNaN(value) || value < 1 ? undefined : Math.min(value, paging?.pageMax ?? value));
  };
  return (
    <div class="pager">
      <label>
        Page size
        <input class="input input-xs w-16" type="number" min={1} max={paging?.pageMax} value={size ?? ''} placeholder="all" onChange={changeSize} />
      </label>
      <span>
        {before < last ? before + 1 : 0}–{before < last ? last : 0}
        {!more && ` of ${total}`}
      </span>
      <div class="join">
        <button type="button" class="btn btn-xs btn-ghost btn-square join-item" aria-label="Previous page" disabled={!prev} onClick={() => onPage(page - 1)}>
          <ChevronLeft size={16} aria-hidden="true" />
        </button>
        <button type="button" class="btn btn-xs btn-ghost btn-square join-item" aria-label="Next page" disabled={!next} onClick={() => onPage(page + 1)}>
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
