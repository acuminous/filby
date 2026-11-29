import type { ComponentChildren } from 'preact';

import { Empty } from '../../components/Status';
import { Value } from '../../components/Value';
import { type Change, changeOf } from '../../delta';
import type { DeltaEntry, Document, EntityField } from '../../types';

const ELBOW = 'M0.5 23H6V3M3 6.5 6 3l3 3.5';
const BRACKET = 'M0.5 23H6V4H0.5';

export function Aggregate({ fields, records }: { fields: EntityField[]; records: Document[] }) {
  if (records.length === 0) return <Empty>No records</Empty>;
  return (
    <Table fields={fields}>
      {records.map((record, index) => (
        <tr key={String(index)}>
          {fields.map(({ name, type }) => (
            <td key={name}>
              <Value type={type} value={record[name]} />
            </td>
          ))}
        </tr>
      ))}
    </Table>
  );
}

export function Delta({ fields, entries }: { fields: EntityField[]; entries: DeltaEntry[] }) {
  if (entries.length === 0) return <Empty>No changes</Empty>;
  return (
    <Table fields={fields}>
      {entries.map((entry, index) => (
        <Rows key={String(index)} fields={fields} change={changeOf(entry, fields)} />
      ))}
    </Table>
  );
}

function Table({ fields, children }: { fields: EntityField[]; children: ComponentChildren }) {
  return (
    <div class="panel scrolls">
      <table class="documents records">
        <thead>
          <tr>
            {fields.map(({ name, key }) => (
              <th key={name}>
                {name}
                {key && <span class="key">KEY</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

// The arrow rises beside whichever of the two values is wider, so the old value is laid over a hidden copy of the new one.
function Rows({ fields, change: { kind, record, old } }: { fields: EntityField[]; change: Change }) {
  return (
    <>
      <tr class={kind}>
        {fields.map(({ name, type }) => (
          <td key={name}>
            {name in record &&
              (kind === 'deleted' ? (
                <del>
                  <Value type={type} value={record[name]} />
                </del>
              ) : (
                <Value type={type} value={record[name]} />
              ))}
          </td>
        ))}
      </tr>
      {(kind === 'updated' || kind === 'again') && (
        <tr class="old">
          {fields.map(({ name, type }) => (
            <td key={name}>
              {name in old && (
                <span class="old-value">
                  <span class="before">
                    <span>
                      <Value type={type} value={old[name]} />
                    </span>
                  </span>
                  {kind === 'updated' && (
                    <span class="sizer" aria-hidden="true">
                      <Value type={type} value={record[name]} />
                    </span>
                  )}
                  {kind === 'again' ? <Mark shape="bracket" label="Unchanged" path={BRACKET} /> : <Mark shape="elbow" label="Replaced" path={ELBOW} />}
                </span>
              )}
            </td>
          ))}
        </tr>
      )}
    </>
  );
}

function Mark({ shape, label, path }: { shape: string; label: string; path: string }) {
  return (
    <svg class={`mark ${shape}`} viewBox="0 0 10 28" role="img" aria-label={label}>
      <path d={path} />
    </svg>
  );
}
