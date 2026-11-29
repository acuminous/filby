import { ArrowUpRight } from 'lucide-preact';

export function MigrationFile({ migrationsUrl, name }: { migrationsUrl: string | undefined; name: string }) {
  if (!migrationsUrl) return <span class="file">{name}</span>;
  return (
    <a class="file" href={`${migrationsUrl}/${encodeURIComponent(name)}`} target="_blank" rel="noreferrer">
      {name}
      <ArrowUpRight size={12} aria-hidden="true" />
    </a>
  );
}
