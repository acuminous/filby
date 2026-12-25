import { TriangleAlert } from 'lucide-preact';
import type { ComponentChildren } from 'preact';

export function Notice({ kind, role, children }: { kind: 'warning' | 'error'; role?: 'alert'; children: ComponentChildren }) {
  return (
    <span class={`notice ${kind}`} role={role}>
      <TriangleAlert aria-hidden="true" />
      <span>{children}</span>
    </span>
  );
}
