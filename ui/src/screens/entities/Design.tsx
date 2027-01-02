import { conditions } from '../../checks';
import { FieldType } from '../../components/FieldType';
import { IndexTable } from '../../components/IndexTable';
import { changeSetsPath, entityPath } from '../../routes';
import type { EntityDeclaration, Reference } from '../../types';

export function Design({ server, entity }: { server: string; entity: EntityDeclaration }) {
  const served = entity.fields.some(({ json }) => json);
  const { references = [], referencedBy = [] } = entity;
  const refers = references.length > 0;
  return (
    <div class="entity-design">
      <section aria-labelledby="used-by">
        <h2 id="used-by">Used by</h2>
        {entity.projections.length === 0 ? (
          <p>None</p>
        ) : (
          <ul class="used-by">
            {entity.projections.map(({ name, version }) => (
              <li key={`${name} v${version}`}>
                <a href={changeSetsPath(server, name, version)}>
                  {name} v{version}
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section class={['fields', served && 'served', refers && 'refers'].filter(Boolean).join(' ')} aria-labelledby="fields">
        <h2 id="fields">Fields</h2>
        <IndexTable columns={['Field', 'Type', ...(served ? ['JSON'] : []), 'Nullable', ...(refers ? ['References'] : []), 'Since']}>
          {entity.fields.map(({ name, type, json, key, nullable, since }) => (
            <tr key={name}>
              <td class="mono">
                <span>{name}</span>
                {key && <span class="key">PK</span>}
              </td>
              <td class="mono">
                <FieldType server={server} type={type} />
              </td>
              {served && <td>{json}</td>}
              <td>{nullable && 'nullable'}</td>
              {refers && (
                <td class="references">
                  {references.flatMap(({ entity: target, on }, index) =>
                    on
                      .filter(({ field }) => field === name)
                      .map(({ key: targetKey }) => (
                        <div key={`${index} ${targetKey}`}>
                          <EntityLink server={server} entity={target} /> <span class="mono">{targetKey}</span>
                        </div>
                      )),
                  )}
                </td>
              )}
              <td>
                {since !== null && (
                  <span class="since">
                    <span class="sr-only">Change set </span>#{since}
                  </span>
                )}
              </td>
            </tr>
          ))}
        </IndexTable>
      </section>
      {referencedBy.length > 0 && (
        <section aria-labelledby="referenced-by">
          <h2 id="referenced-by">Referenced by</h2>
          <IndexTable columns={['Entity', 'Field']}>
            {referencedBy.map(({ entity: source, on }, index) => (
              <tr key={String(index)}>
                <td>
                  <EntityLink server={server} entity={source} />
                </td>
                <td class="mono">
                  {on.map(({ field }) => (
                    <div key={field}>{field}</div>
                  ))}
                </td>
              </tr>
            ))}
          </IndexTable>
        </section>
      )}
      {entity.checks.length > 0 && (
        <section aria-labelledby="checks">
          <h2 id="checks">Checks</h2>
          <IndexTable columns={['Name', 'Expression']}>
            {entity.checks.map(({ name, expression }) => (
              <tr key={name}>
                <td class="mono">{name}</td>
                <td class="mono expression">
                  {conditions(expression).map((condition, index) => (
                    <div key={String(index)}>{condition}</div>
                  ))}
                </td>
              </tr>
            ))}
          </IndexTable>
        </section>
      )}
    </div>
  );
}

function EntityLink({ server, entity: { name, version } }: { server: string; entity: Reference }) {
  return (
    <a class="ref" href={entityPath(server, name, version, 'design')}>
      {name} v{version}
    </a>
  );
}
