import { IndexTable, Name } from '../../components/IndexTable';
import { PageHeader } from '../../components/PageHeader';
import { Empty, ErrorMessage, Loading } from '../../components/Status';
import { Trail } from '../../components/Trail';
import { both } from '../../hooks';
import { LatestOnly, useListing } from '../../listing';
import { everyVersion, latest, useEntities, useLists, usedBy, versioned } from '../../model';
import { entityPath } from '../../routes';
import { useServer } from '../../server';

export function EntitiesIndex() {
  const server = useServer();
  const listing = useListing();
  const resource = both(useLists(server.id), useEntities(server.id, listing.everyVersion));
  const summaries = resource.status === 'ready' ? resource.data[0].entities : [];
  const newest = latest(summaries);
  const rows = resource.status === 'ready' ? (listing.everyVersion ? everyVersion(resource.data[1]) : resource.data[1].map((entity) => ({ ...entity, versions: newest.find(({ name }) => name === entity.name)?.versions ?? 1 }))) : [];
  return (
    <>
      <Trail server={server} page="Entities" />
      <PageHeader name="Entities">{newest.length < summaries.length && <LatestOnly checked={!listing.everyVersion} onChange={listing.toggleVersions} />}</PageHeader>
      {resource.status === 'loading' && <Loading />}
      {resource.status === 'error' && <ErrorMessage error={resource.error} />}
      {resource.status === 'ready' && rows.length === 0 && <Empty>No entities</Empty>}
      {resource.status === 'ready' && rows.length > 0 && (
        <>
          <IndexTable columns={['Entity', 'Key', 'Fields', 'Used by']}>
            {listing.paged(rows).map((entity) => {
              const projections = usedBy(entity);
              return (
                <tr key={versioned(entity)} class="row">
                  <td class="whitespace-nowrap">
                    <Name name={entity.name} version={entity.version} versions={entity.versions} href={entityPath(server.id, entity.name, entity.version)} />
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
          {listing.pager(rows.length)}
        </>
      )}
    </>
  );
}
