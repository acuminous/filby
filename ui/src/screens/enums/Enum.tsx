import { useRoute } from 'preact-iso';

import { getEnum } from '../../api/enums';
import { IndexTable } from '../../components/IndexTable';
import { ErrorMessage, Loading } from '../../components/Status';
import { Trail } from '../../components/Trail';
import { both, useEscape, useResource } from '../../hooks';
import { useEntities, uses } from '../../model';
import { entityPath, indexPath } from '../../routes';
import { useServer } from '../../server';
import type { EntityDeclaration, EnumDeclaration } from '../../types';

export function Enum() {
  const { params } = useRoute();
  const server = useServer();
  const name = params.name ?? '';
  const resource = both(
    useResource(() => getEnum(server.id, name), `${server.id}/${name}`),
    useEntities(server.id),
  );
  const declaration = resource.status === 'ready' ? resource.data[0] : undefined;
  const title = declaration?.declaredName ?? name;
  useEscape(indexPath(server.id, 'enums'));
  return (
    <>
      <Trail server={server} kind="enums" crumbs={[{ label: title }]} />
      <header class="page-header">
        <div class="title">
          <h1>{title}</h1>
          {declaration && declaration.name !== title && <span class="type">{declaration.name}</span>}
        </div>
      </header>
      {resource.status === 'loading' && <Loading />}
      {resource.status === 'error' && <ErrorMessage error={resource.error} />}
      {resource.status === 'ready' && <Declaration server={server.id} enumeration={resource.data[0]} entities={resource.data[1]} />}
    </>
  );
}

function Declaration({ server, enumeration, entities }: { server: string; enumeration: EnumDeclaration; entities: EntityDeclaration[] }) {
  return (
    <div class="enum-page">
      <section aria-labelledby="values">
        <h2 id="values">Values</h2>
        <IndexTable columns={['', 'Value', 'Since']}>
          {enumeration.values.map(({ value, since }, index) => (
            <tr key={value}>
              <td class="position">{index + 1}</td>
              <td>{value}</td>
              <td>{since !== null && `change set ${since}`}</td>
            </tr>
          ))}
        </IndexTable>
      </section>
      <section aria-labelledby="used-by">
        <h2 id="used-by">Used by</h2>
        <IndexTable columns={['Entity', 'Field']}>
          {uses(enumeration, entities).map(({ entity, field }) => (
            <tr key={`${entity.name}/${field.name}`}>
              <td>
                <a class="ref" href={entityPath(server, entity.name, entity.version, 'design')}>
                  {entity.name}
                </a>{' '}
                <span class="version">v{entity.version}</span>
              </td>
              <td class="mono">{field.name}</td>
            </tr>
          ))}
        </IndexTable>
      </section>
    </div>
  );
}
