import { IndexTable, Name } from '../../components/IndexTable';
import { PageHeader } from '../../components/PageHeader';
import { Empty, ErrorMessage, Loading } from '../../components/Status';
import { Trail } from '../../components/Trail';
import { both } from '../../hooks';
import { latest, useEntities, useLists, usedBy } from '../../model';
import { entityPath } from '../../routes';
import { useServer } from '../../server';

export function EntitiesIndex() {
  const server = useServer();
  const resource = both(useLists(server.id), useEntities(server.id));
  return (
    <>
      <Trail server={server} />
      <PageHeader name="Entities" />
      {resource.status === 'loading' && <Loading />}
      {resource.status === 'error' && <ErrorMessage error={resource.error} />}
      {resource.status === 'ready' && resource.data[1].length === 0 && <Empty>No entities</Empty>}
      {resource.status === 'ready' && resource.data[1].length > 0 && (
        <IndexTable columns={['Entity', 'Key', 'Fields', 'Used by']}>
          {resource.data[1].map((entity) => {
            const projections = usedBy(entity);
            const versions = latest(resource.data[0].entities).find(({ name }) => name === entity.name)?.versions ?? 1;
            return (
              <tr key={entity.name} class="row">
                <td>
                  <Name name={entity.name} version={entity.version} versions={versions} href={entityPath(server.id, entity.name, entity.version)} />
                </td>
                <td class="mono">
                  {entity.fields
                    .filter(({ key }) => key)
                    .map(({ name }) => name)
                    .join(', ')}
                </td>
                <td>{entity.fields.length}</td>
                <td>{projections.length > 0 ? projections.join(', ') : <span class="unused">None</span>}</td>
              </tr>
            );
          })}
        </IndexTable>
      )}
    </>
  );
}
