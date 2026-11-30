import type { Trouble } from '../hookStatus';
import { Warning } from './Warning';

export type Tab = { label: string; href: string; current: boolean; count?: number; warning?: { kind: Trouble; label: string } };

export function TabStrip({ label, tabs }: { label: string; tabs: Tab[] }) {
  return (
    <nav class="tabstrip" aria-label={label}>
      {tabs.map(({ label: text, href, current, count, warning }) => (
        <a key={text} href={href} aria-current={current ? 'page' : undefined}>
          {text}
          {warning ? <Warning {...warning} /> : count !== undefined && <span class="count">{count}</span>}
        </a>
      ))}
    </nav>
  );
}
