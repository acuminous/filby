import { Warning } from './Warning';

export type Tab = { label: string; href: string; current: boolean; count?: number; warning?: string };

export function TabStrip({ label, tabs }: { label: string; tabs: Tab[] }) {
  return (
    <nav class="tabstrip" aria-label={label}>
      {tabs.map(({ label: text, href, current, count, warning }) => (
        <a key={text} href={href} aria-current={current ? 'page' : undefined}>
          {text}
          {warning ? <Warning kind="gave-up" label={warning} /> : count !== undefined && <span class="count">{count}</span>}
        </a>
      ))}
    </nav>
  );
}
