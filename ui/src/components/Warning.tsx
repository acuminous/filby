import { CircleAlert, TriangleAlert } from 'lucide-preact';

import type { Trouble } from '../hookStatus';

export function Warning({ kind, label }: { kind: Trouble; label: string }) {
  const Icon = kind === 'overdue' ? TriangleAlert : CircleAlert;
  return (
    <span class={`warning ${kind}`} role="img" aria-label={label}>
      <Icon size={16} strokeWidth={2.2} aria-hidden="true" />
    </span>
  );
}
