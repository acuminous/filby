import { TriangleAlert } from 'lucide-preact';

import type { Trouble } from '../hookStatus';

export function Warning({ kind, label }: { kind: Trouble; label: string }) {
  return (
    <span class={`warning ${kind}`} role="img" aria-label={label}>
      <TriangleAlert size={16} strokeWidth={2.2} aria-hidden="true" />
    </span>
  );
}
