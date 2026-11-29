import { IndexTable } from '../../components/IndexTable';
import { PageHeader } from '../../components/PageHeader';
import { Empty, ErrorMessage, Loading } from '../../components/Status';
import { Trail } from '../../components/Trail';
import { plural } from '../../format';
import { both } from '../../hooks';
import { useEntities, useLists, uses } from '../../model';
import { useServer } from '../../server';
import type { EnumDeclaration } from '../../types';

const SHOWN = 4;

export function EnumsIndex() {
  const server = useServer();
  const resource = both(useLists(server.id), useEntities(server.id));
  return (
    <>
      <Trail server={server} />
      <PageHeader name="Enums" />
      {resource.status === 'loading' && <Loading />}
      {resource.status === 'error' && <ErrorMessage error={resource.error} />}
      {resource.status === 'ready' && resource.data[0].enums.length === 0 && <Empty>No enums</Empty>}
      {resource.status === 'ready' && resource.data[0].enums.length > 0 && (
        <IndexTable columns={['Enum', 'Values', 'Used by']}>
          {resource.data[0].enums.map((enumeration) => (
            <tr key={enumeration.name}>
              <td>
                <span class="name mono">{enumeration.name}</span>
              </td>
              <td class="muted">{firstValues(enumeration)}</td>
              <td>{plural(uses(enumeration, resource.data[1]), 'field')}</td>
            </tr>
          ))}
        </IndexTable>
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
