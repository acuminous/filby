import { ArrowUpRight } from 'lucide-preact';

import type { Migration } from '../types';

const WEB_ADDRESS = /^https?:\/\//i;

export function MigrationFile({ migrationsUrl, migration: { name, url } }: { migrationsUrl: string | undefined; migration: Migration }) {
  const href = url && WEB_ADDRESS.test(url) ? url : migrationsUrl && `${migrationsUrl}/${encodeURIComponent(name)}`;
  if (!href) return <span class="file">{name}</span>;
  return (
    <a class="file" href={href} target="_blank" rel="noreferrer">
      {name}
      <ArrowUpRight size={12} aria-hidden="true" />
    </a>
  );
}
