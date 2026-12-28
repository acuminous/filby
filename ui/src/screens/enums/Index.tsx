import { IndexTable } from '../../components/IndexTable';
import { PageHeader } from '../../components/PageHeader';
import { Empty, ErrorMessage, Loading } from '../../components/Status';
import { Trail } from '../../components/Trail';
import { plural } from '../../format';
import { both } from '../../hooks';
import { useListing } from '../../listing';
import { useEntities, useLists, uses } from '../../model';
import { enumPath } from '../../routes';
import { useServer } from '../../server';
import type { EnumDeclaration } from '../../types';

const SHOWN = 4;

export function EnumsIndex() {
  const server = useServer();
  const listing = useListing();
  const resource = both(useLists(server.id), useEntities(server.id));
  return (
    <>
      <Trail server={server} page="Enums" />
      <PageHeader name="Enums" />
      {resource.status === 'loading' && <Loading />}
      {resource.status === 'error' && <ErrorMessage error={resource.error} />}
      {resource.status === 'ready' && resource.data[0].enums.length === 0 && <Empty>No enums</Empty>}
      {resource.status === 'ready' && resource.data[0].enums.length > 0 && (
        <>
          <IndexTable columns={['Enum', 'Type name', 'Values', 'Used by']}>
            {listing.paged(resource.data[0].enums).map((enumeration) => (
              <tr key={enumeration.name} class="row">
                <td>
                  <a class="name" href={enumPath(server.id, enumeration.name)}>
                    {enumeration.declaredName ?? enumeration.name}
                  </a>
                </td>
                <td class="mono">{enumeration.name}</td>
                <td class="muted">{firstValues(enumeration)}</td>
                <td>{plural(uses(enumeration, resource.data[1]).length, 'field')}</td>
              </tr>
            ))}
          </IndexTable>
          {listing.pager(resource.data[0].enums.length)}
        </>
      )}
    </>
  );
}

function firstValues({ values }: EnumDeclaration) {
  const shown = values
    .slice(0, SHOWN)
    .map(({ value }) => value)
    .join(', ');
  return values.length > SHOWN ? `${shown} and ${values.length - SHOWN} more` : shown;
}
