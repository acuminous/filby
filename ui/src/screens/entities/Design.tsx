import { conditions } from '../../checks';
import { FieldType } from '../../components/FieldType';
import { IndexTable } from '../../components/IndexTable';
import { changeSetsPath, entityPath } from '../../routes';
import type { EntityDeclaration, EntityReference, Reference } from '../../types';

export function Design({ server, entity }: { server: string; entity: EntityDeclaration }) {
  const served = entity.fields.some(({ json }) => json);
  const { references = [], referencedBy = [] } = entity;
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
      <section class={served ? 'fields served' : 'fields'} aria-labelledby="fields">
        <h2 id="fields">Fields</h2>
        <IndexTable columns={['Field', 'Type', ...(served ? ['JSON'] : []), 'Key', 'Nullable', 'Since']}>
          {entity.fields.map(({ name, type, json, key, nullable, since }) => (
            <tr key={name}>
              <td class="mono">{name}</td>
              <td class="mono">
                <FieldType server={server} type={type} />
                {references
                  .filter(({ on }) => on.some(({ field }) => field === name))
                  .map(({ entity: target }) => (
                    <span key={`${target.name} v${target.version}`} class="refers">
                      {' → '}
                      <EntityLink server={server} entity={target} />
                    </span>
                  ))}
              </td>
              {served && <td>{json}</td>}
              <td>{key && <span class="key">KEY</span>}</td>
              <td>{nullable && 'nullable'}</td>
              <td>{since !== null && `change set ${since}`}</td>
            </tr>
          ))}
        </IndexTable>
      </section>
      <References id="references" title="References" server={server} references={references} />
      <References id="referenced-by" title="Referenced by" server={server} references={referencedBy} />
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

function References({ id, title, server, references }: { id: string; title: string; server: string; references: EntityReference[] }) {
  if (references.length === 0) return null;
  return (
    <section class="references" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      <IndexTable columns={['Entity', 'Field', 'Key']}>
        {references.map(({ entity, on }, index) => (
          <tr key={String(index)} class="row">
            <td>
              <EntityLink server={server} entity={entity} />
            </td>
            <td class="mono">
              {on.map(({ field }) => (
                <div key={field}>{field}</div>
              ))}
            </td>
            <td class="mono">
              {on.map(({ field, key }) => (
                <div key={field}>{key}</div>
              ))}
            </td>
          </tr>
        ))}
      </IndexTable>
    </section>
  );
}

function EntityLink({ server, entity: { name, version } }: { server: string; entity: Reference }) {
  return (
    <a class="name" href={entityPath(server, name, version, 'design')}>
      {name} v{version}
    </a>
  );
}
