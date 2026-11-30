import type { Part, View } from '../address';

const LABELS: Record<View | Part, string> = { table: 'Table', json: 'JSON', csv: 'CSV', delta: 'Delta', aggregate: 'Aggregate' };

type Props<T> = { label?: string; views: readonly T[]; view: T; href: (view: T) => string };

export function ViewSwitch<T extends View | Part>({ label = 'View', views, view, href }: Props<T>) {
  return (
    <nav class="views" aria-label={label}>
      {views.map((candidate) => (
        <a key={candidate} href={href(candidate)} aria-current={candidate === view ? 'true' : undefined}>
          {LABELS[candidate]}
        </a>
      ))}
    </nav>
  );
}
