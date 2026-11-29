import { useRoute } from 'preact-iso';

import { getHook, getHookStatus } from '../../api/hooks';
import { HookStatusTable } from '../../components/HookStatus';
import { ErrorMessage, Loading } from '../../components/Status';
import { Trail } from '../../components/Trail';
import { forProjection, report } from '../../hookStatus';
import { both, useEscape, useResource } from '../../hooks';
import { useLists } from '../../model';
import { changeSetsPath, indexPath } from '../../routes';
import { useServer } from '../../server';
import type { HookDeclaration, HookStatus, Reference, Server } from '../../types';

export function Hook() {
  const { params } = useRoute();
  const server = useServer();
  const name = params.name ?? '';
  const resource = both(
    useResource(() => load(server.id, name), `${server.id}/${name}`),
    useLists(server.id),
  );
  const description = resource.status === 'ready' ? resource.data[0].declaration.description : null;
  useEscape(indexPath(server.id, 'hooks'));
  return (
    <>
      <Trail server={server} kind="hooks" crumbs={[{ label: name }]} />
      <header class="page-header">
        <div>
          <h1 class="mono">{name}</h1>
          {description && <p class="description">{description}</p>}
        </div>
      </header>
      {resource.status === 'loading' && <Loading />}
      {resource.status === 'error' && <ErrorMessage error={resource.error} />}
      {resource.status === 'ready' && <Declaration server={server} {...resource.data[0]} projections={resource.data[1].projections} />}
    </>
  );
}

async function load(server: string, name: string) {
  const [declaration, status] = await Promise.all([getHook(server, name), getHookStatus(server, name)]);
  return { declaration, status };
}

type Props = { server: Server; declaration: HookDeclaration; status: HookStatus; projections: Reference[] };

function Declaration({ server, declaration, status, projections }: Props) {
  const covered = declaration.projection ? [declaration.projection] : projections;
  const delivered = status.deliveries.map(({ projection }) => projection).filter((projection) => !covered.some(same(projection)));
  const rows = [...covered, ...delivered].map((projection) => ({
    key: `${projection.name} v${projection.version}`,
    report: report(forProjection(status, projection)),
    cells: (
      <td class="xl:whitespace-nowrap">
        <Projection server={server.id} projection={projection} listed={projections.some(same(projection))} />
      </td>
    ),
  }));
  return (
    <div class="hook-page">
      <dl class="facts">
        <dt>Event</dt>
        <dd class="mono">{declaration.event}</dd>
        <dt>Covers</dt>
        <dd>{declaration.projection ? <Projection server={server.id} projection={declaration.projection} listed={projections.some(same(declaration.projection))} /> : 'Every projection'}</dd>
      </dl>
      <section aria-labelledby="deliveries">
        <h2 id="deliveries">Deliveries</h2>
        <HookStatusTable server={server.name} columns={['Projection']} rows={rows} />
      </section>
    </div>
  );
}

function Projection({ server, projection: { name, version }, listed }: { server: string; projection: Reference; listed: boolean }) {
  return (
    <>
      {listed ? (
        <a class="ref" href={changeSetsPath(server, name, version)}>
          {name}
        </a>
      ) : (
        name
      )}{' '}
      <span class="version">v{version}</span>
    </>
  );
}

function same({ name, version }: Reference) {
  return (other: Reference) => other.name === name && other.version === version;
}
