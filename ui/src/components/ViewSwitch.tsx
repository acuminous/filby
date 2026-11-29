import type { View } from '../address';

const LABELS: Record<View, string> = { table: 'Table', json: 'JSON', csv: 'CSV' };

type Props = { views: View[]; view: View; href: (view: View) => string };

export function ViewSwitch({ views, view, href }: Props) {
  return (
    <nav class="views" aria-label="View">
      {views.map((candidate) => (
        <a key={candidate} href={href(candidate)} aria-current={candidate === view ? 'true' : undefined}>
          {LABELS[candidate]}
        </a>
      ))}
    </nav>
  );
}
