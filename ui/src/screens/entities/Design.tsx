import { conditions } from '../../checks';
import { FieldType } from '../../components/FieldType';
import { IndexTable } from '../../components/IndexTable';
import { changeSetsPath } from '../../routes';
import type { EntityDeclaration } from '../../types';

export function Design({ server, entity }: { server: string; entity: EntityDeclaration }) {
  const served = entity.fields.some(({ json }) => json);
  return (
    <div class="entity-design">
      <section aria-labelledby="used-by">
        <h2 id="used-by">Used by</h2>
        {entity.projections.length === 0 ? (
          <p class="guide">
            <strong>None.</strong> Clients cannot fetch this entity's data or be told when it changes until a projection reads it.
          </p>
        ) : (
          <ul class="used-by">
            {entity.projections.map(({ name, version }) => (
              <li key={`${name} v${version}`}>
                <a href={changeSetsPath(server, name, version)}>
                  <span class="name">{name}</span> <span class="version">v{version}</span>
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
              </td>
              {served && <td>{json}</td>}
              <td>{key && <span class="key">KEY</span>}</td>
              <td>{nullable && 'nullable'}</td>
              <td>{since !== null && `change set ${since}`}</td>
            </tr>
          ))}
        </IndexTable>
      </section>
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
