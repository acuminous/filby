import { ChevronDown, ChevronRight } from 'lucide-preact';

import { type Shape, read, rowsOf } from '../shape';
import type { Document } from '../types';
import { Value } from './Value';

type Props = { shape: Shape; rows: Document[]; open: string[]; onToggle: (key: string) => void; within?: string };

export function DocumentTable({ shape, rows, open, onToggle, within = '' }: Props) {
  const opens = shape.nests.length > 0;
  return (
    <div class="panel scrolls">
      <table class="documents">
        <thead>
          <tr>
            {opens && <th class="lead" />}
            {shape.columns.map(({ label }) => (
              <th key={label}>{label}</th>
            ))}
            {shape.nests.map(({ name }) => (
              <th key={name} class="count">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <Row key={String(index)} shape={shape} row={row} id={`${within}${index}`} open={open} onToggle={onToggle} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

type RowProps = { shape: Shape; row: Document; id: string; open: string[]; onToggle: (key: string) => void };

function Row({ shape, row, id, open, onToggle }: RowProps) {
  const nests = shape.nests.map((nest) => ({ ...nest, rows: rowsOf(read(row, nest.path)) }));
  const opens = nests.some(({ rows }) => rows.length > 0);
  const opened = opens && open.includes(id);
  return (
    <>
      <tr class={opens ? (opened ? 'opens opened' : 'opens') : undefined} onClick={opens ? () => onToggle(id) : undefined}>
        {nests.length > 0 && (
          <td class="lead">
            {opens && (
              <button type="button" aria-label="Nested rows" aria-expanded={opened}>
                {opened ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />}
              </button>
            )}
          </td>
        )}
        {shape.columns.map(({ label, path, type }) => (
          <td key={label}>
            <Value type={type} value={read(row, path)} />
          </td>
        ))}
        {nests.map(({ name, rows }) => (
          <td key={name} class="count">
            {rows.length}
          </td>
        ))}
      </tr>
      {opened && (
        <tr class="beneath">
          <td colSpan={1 + shape.columns.length + nests.length}>
            {nests.map(({ name, shape: nested, rows }) => (
              <section key={name} class="nest">
                <h2 class="title">
                  <span class="mono">{name}</span> <span class="count">{rows.length}</span>
                </h2>
                {rows.length > 0 && <DocumentTable shape={nested} rows={rows} open={open} onToggle={onToggle} within={`${id}.${name}.`} />}
              </section>
            ))}
          </td>
        </tr>
      )}
    </>
  );
}
