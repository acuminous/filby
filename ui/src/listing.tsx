import { useLocation } from 'preact-iso';

import { Paging } from './components/Paging';
import { useQuery } from './hooks';

const PAGE_SIZE = 25;

export function useListing(pageSize = PAGE_SIZE) {
  const { path, route } = useLocation();
  const query = useQuery();
  const size = natural(query.get('fby_page_size')) ?? pageSize;
  const page = natural(query.get('fby_page')) ?? 1;
  const go = (change: (next: URLSearchParams) => void) => {
    const next = new URLSearchParams(query);
    change(next);
    route(next.size > 0 ? `${path}?${next}` : path);
  };
  const turn = (number: number) => go((next) => (number > 1 ? next.set('fby_page', String(number)) : next.delete('fby_page')));
  const resize = (chosen: number | undefined) =>
    go((next) => {
      next.delete('fby_page');
      if (chosen && chosen !== pageSize) next.set('fby_page_size', String(chosen));
      else next.delete('fby_page_size');
    });
  const everyVersion = query.get('fby_versions') === 'all';
  return {
    page,
    size,
    turn,
    resize,
    everyVersion,
    toggleVersions: () =>
      go((next) => {
        next.delete('fby_page');
        if (everyVersion) next.delete('fby_versions');
        else next.set('fby_versions', 'all');
      }),
    paged: <T,>(rows: T[]) => rows.slice((page - 1) * size, page * size),
    pager: (total: number) => <Paging paging={null} page={page} size={size} total={total} prev={page > 1} next={page * size < total} onPage={turn} onSize={resize} />,
  };
}

export function LatestOnly({ checked, onChange }: { checked: boolean; onChange: () => void }) {
  return (
    <label class="latest-only">
      <input type="checkbox" class="checkbox checkbox-xs" checked={checked} onChange={onChange} />
      Latest versions only
    </label>
  );
}

function natural(text: string | null) {
  const number = Number(text);
  return Number.isInteger(number) && number > 0 ? number : undefined;
}
