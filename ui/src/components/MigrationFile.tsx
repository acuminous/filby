import { ArrowUpRight } from 'lucide-preact';

import type { Migration } from '../types';

const WEB_ADDRESS = /^https?:\/\//i;

export function MigrationFile({ migration: { name, url } }: { migration: Migration }) {
  if (!url || !WEB_ADDRESS.test(url)) return <span class="file">{name}</span>;
  return (
    <a class="file" href={url} target="_blank" rel="noreferrer">
      {name}
      <ArrowUpRight size={12} aria-hidden="true" />
    </a>
  );
}
