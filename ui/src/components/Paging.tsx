import { ChevronLeft, ChevronRight } from 'lucide-preact';

import type { ProjectionPaging } from '../types';

type Props = { paging: ProjectionPaging | null; page: number; size: number | undefined; total: number; prev: boolean; next: boolean; onPage: (page: number) => void; onSize: (size: number | undefined) => void };

export function Paging({ paging, page, size, total, prev, next, onPage, onSize }: Props) {
  const before = size === undefined ? (page === 1 ? 0 : total) : (page - 1) * size;
  const last = Math.min(total, size === undefined ? total : before + size);
  const changeSize = (event: Event) => {
    const value = (event.currentTarget as HTMLInputElement).valueAsNumber;
    onSize(Number.isNaN(value) || value < 1 ? undefined : Math.min(value, paging?.pageMax ?? value));
  };
  return (
    <div class="pager">
      <span>
        {before < last ? before + 1 : 0}–{before < last ? last : 0} of {total}
      </span>
      <label>
        Page size
        <input class="input input-xs w-16" type="number" min={1} max={paging?.pageMax} value={size ?? ''} placeholder="all" onChange={changeSize} />
        {paging && <span>max {paging.pageMax}</span>}
      </label>
      <span class="spacer" />
      <div class="join">
        <button type="button" class="btn btn-xs btn-ghost join-item" disabled={!prev} onClick={() => onPage(page - 1)}>
          <ChevronLeft size={14} aria-hidden="true" />
          Previous
        </button>
        <span class="btn btn-xs btn-ghost join-item no-animation pointer-events-none">page {page}</span>
        <button type="button" class="btn btn-xs btn-ghost join-item" disabled={!next} onClick={() => onPage(page + 1)}>
          Next
          <ChevronRight size={14} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
