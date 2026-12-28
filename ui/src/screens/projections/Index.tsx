import { IndexTable, Name } from '../../components/IndexTable';
import { PageHeader } from '../../components/PageHeader';
import { Empty, ErrorMessage, Loading } from '../../components/Status';
import { Trail } from '../../components/Trail';
import { both } from '../../hooks';
import { LatestOnly, useListing } from '../../listing';
import { everyVersion, latest, useChangeSetCounts, useLists, versioned } from '../../model';
import { changeSetsPath, entityPath } from '../../routes';
import { useServer } from '../../server';

export function ProjectionsIndex() {
  const server = useServer();
  const listing = useListing();
  const resource = both(useLists(server.id), useChangeSetCounts(server.id, listing.everyVersion));
  const projections = resource.status === 'ready' ? resource.data[0].projections : [];
  const newest = latest(projections);
  const rows = listing.everyVersion ? everyVersion(projections) : newest;
  return (
    <>
      <Trail server={server} page="Projections" />
      <PageHeader name="Projections">{newest.length < projections.length && <LatestOnly checked={!listing.everyVersion} onChange={listing.toggleVersions} />}</PageHeader>
      {resource.status === 'loading' && <Loading />}
      {resource.status === 'error' && <ErrorMessage error={resource.error} />}
      {resource.status === 'ready' && rows.length === 0 && <Empty>No projections</Empty>}
      {resource.status === 'ready' && rows.length > 0 && (
        <>
          <IndexTable columns={['Projection', 'Description', 'Root', 'Change sets']}>
            {listing.paged(rows).map(({ name, version, versions, description, root }) => (
              <tr key={versioned({ name, version })} class="row">
                <td class="whitespace-nowrap">
                  <Name name={name} version={version} versions={versions} href={changeSetsPath(server.id, name, version)} />
                </td>
                <td class="muted">{description}</td>
                <td class="whitespace-nowrap">
                  {root ? (
                    <a class="ref" href={entityPath(server.id, root.name, root.version)}>
                      {root.name} <span class="version">v{root.version}</span>
                    </a>
                  ) : (
                    <span class="muted">Custom SQL</span>
                  )}
                </td>
                <td>{resource.data[1][versioned({ name, version })]}</td>
              </tr>
            ))}
          </IndexTable>
          {listing.pager(rows.length)}
        </>
      )}
    </>
  );
}
