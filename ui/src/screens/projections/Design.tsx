import { IndexTable } from '../../components/IndexTable';
import { entityPath } from '../../routes';
import { structure } from '../../structure';
import type { EntityDeclaration, ProjectionDeclaration } from '../../types';
import { Structure } from './Structure';

type Props = { server: string; declaration: ProjectionDeclaration; entities: EntityDeclaration[] };

export function Design({ server, declaration, entities }: Props) {
  const { parameters, dependencies, columns, query } = declaration;
  const root = structure(declaration, entities);
  return (
    <div class="projection-design">
      {parameters.length > 0 && (
        <section>
          <h2>Filters</h2>
          <IndexTable columns={['Filter', 'Match', 'Field']}>
            {parameters.map((parameter) => (
              <tr key={parameter.name}>
                <td class="mono">{parameter.name}</td>
                <td>{parameter.match}</td>
                <td class="mono">{parameter.field}</td>
              </tr>
            ))}
          </IndexTable>
        </section>
      )}
      {root && (
        <section>
          <h2>Structure</h2>
          <Structure server={server} level={root} />
        </section>
      )}
      {!root && dependencies.length > 0 && (
        <section>
          <h2>Dependencies</h2>
          <ul class="dependencies">
            {dependencies.map((entity) => (
              <li key={`${entity.name} v${entity.version}`}>
                <a href={entityPath(server, entity.name, entity.version, 'design')}>
                  {entity.name} v{entity.version}
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
      {columns && (
        <section>
          <h2>Columns</h2>
          <IndexTable columns={['Column', 'Type']}>
            {columns.map((column) => (
              <tr key={column.name}>
                <td class="mono">{column.name}</td>
                <td class="mono">{column.type}</td>
              </tr>
            ))}
          </IndexTable>
        </section>
      )}
      {query && (
        <section>
          <h2>Query</h2>
          {/* biome-ignore lint/a11y/noNoninteractiveTabindex: the query scrolls, so it takes focus for the keyboard to scroll it */}
          <section class="query" aria-label="Query" tabIndex={0}>
            <pre>{query}</pre>
          </section>
        </section>
      )}
    </div>
  );
}
