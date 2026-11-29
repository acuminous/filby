import type { ComponentChildren } from 'preact';

import { plural } from '../format';

export function IndexTable({ columns, children }: { columns: string[]; children: ComponentChildren }) {
  return (
    <div class="panel scrolls">
      <table class="index">
        <thead>
          <tr>
            {columns.map((column, index) => (
              <th key={String(index)}>{column}</th>
            ))}
          </tr>
        </thead>
        {/* biome-ignore lint/a11y/useKeyWithClickEvents: the keyboard reaches the link that names each row */}
        <tbody onClick={openRow}>{children}</tbody>
      </table>
    </div>
  );
}

// A link stretched over its row with CSS covers the whole window in Safari 26, which does not let a table row contain it.
function openRow(event: MouseEvent) {
  const target = event.target as HTMLElement;
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  if (target.closest('a, button') || getSelection()?.toString()) return;
  target.closest('tr.row')?.querySelector<HTMLAnchorElement>('a.name')?.click();
}

type NameProps = { name: string; version: number; versions: number; href?: string };

export function Name({ name, version, versions, href }: NameProps) {
  const versioned = (
    <>
      {name} <span class="version">v{version}</span>
    </>
  );
  return (
    <>
      {href ? (
        <a class="name" href={href}>
          {versioned}
        </a>
      ) : (
        <span class="name">{versioned}</span>
      )}
      {versions > 1 && <span class="version"> · {plural(versions, 'version')}</span>}
    </>
  );
}
