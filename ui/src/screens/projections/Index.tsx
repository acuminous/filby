import { IndexTable, Name } from '../../components/IndexTable';
import { PageHeader } from '../../components/PageHeader';
import { Empty, ErrorMessage, Loading } from '../../components/Status';
import { Trail } from '../../components/Trail';
import { both } from '../../hooks';
import { latest, useChangeSetCounts, useLists } from '../../model';
import { changeSetsPath, entityPath } from '../../routes';
import { useServer } from '../../server';

export function ProjectionsIndex() {
  const server = useServer();
  const resource = both(useLists(server.id), useChangeSetCounts(server.id));
  return (
    <>
      <Trail server={server} />
      <PageHeader name="Projections" />
      {resource.status === 'loading' && <Loading />}
      {resource.status === 'error' && <ErrorMessage error={resource.error} />}
      {resource.status === 'ready' && resource.data[0].projections.length === 0 && <Empty>No projections</Empty>}
      {resource.status === 'ready' && resource.data[0].projections.length > 0 && (
        <IndexTable columns={['Projection', 'Description', 'Root', 'Change sets']}>
          {latest(resource.data[0].projections).map(({ name, version, versions, description, root }) => (
            <tr key={name} class="row">
              <td>
                <Name name={name} version={version} versions={versions} href={changeSetsPath(server.id, name, version)} />
              </td>
              <td class="muted">{description}</td>
              <td>
                {root ? (
                  <a class="ref" href={entityPath(server.id, root.name, root.version)}>
                    {root.name} <span class="version">v{root.version}</span>
                  </a>
                ) : (
                  <span class="muted">Custom SQL</span>
                )}
              </td>
              <td>{resource.data[1][name]}</td>
            </tr>
          ))}
        </IndexTable>
      )}
    </>
  );
}
