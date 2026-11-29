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
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

type NameProps = { name: string; version: number; versions: number; href?: string };

export function Name({ name, version, versions, href }: NameProps) {
  return (
    <>
      {href ? (
        <a class="name" href={href}>
          {name}
        </a>
      ) : (
        <span class="name">{name}</span>
      )}{' '}
      <span class="version">
        v{version}
        {versions > 1 && ` · ${plural(versions, 'version')}`}
      </span>
    </>
  );
}
