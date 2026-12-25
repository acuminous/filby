import { TriangleAlert } from 'lucide-preact';
import type { ComponentChildren } from 'preact';

export function Notice({ kind, children }: { kind: 'warning' | 'error'; children: ComponentChildren }) {
  return (
    <span class={`notice ${kind}`}>
      <TriangleAlert aria-hidden="true" />
      <span>{children}</span>
    </span>
  );
}
