import { ArrowUpRight } from 'lucide-preact';

import { currentDocumentsUrl, documentsUrl, openApiUrl } from '../../api/projections';
import { CopyButton } from '../../components/CopyButton';
import { IndexTable } from '../../components/IndexTable';
import { entityPath } from '../../routes';
import { structure } from '../../structure';
import type { ChangeSet, EntityDeclaration, ProjectionDeclaration } from '../../types';
import { Structure } from './Structure';

type Props = { server: string; declaration: ProjectionDeclaration; entities: EntityDeclaration[]; live: ChangeSet | undefined };

export function Design({ server, declaration, entities, live }: Props) {
  const { name, version, parameters, dependencies } = declaration;
  const root = structure(declaration, entities);
  const url = new URL(live ? documentsUrl(server, name, version, live.id, new URLSearchParams()) : currentDocumentsUrl(server, name, version), location.origin).href;
  return (
    <div class="projection-design">
      <section>
        <h2>Request</h2>
        <div class="request">
          <span class="verb">GET</span>
          <code class="url">{url}</code>
          <CopyButton text={url} />
          <a class="btn btn-xs btn-ghost" href={openApiUrl(server)} target="_blank" rel="noreferrer">
            OpenAPI
            <ArrowUpRight size={14} aria-hidden="true" />
          </a>
        </div>
      </section>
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
    </div>
  );
}
