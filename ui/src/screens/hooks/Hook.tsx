import { useSignal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import { useRoute } from 'preact-iso';

import { getHook } from '../../api/hooks';
import { HookStatusTable } from '../../components/HookStatus';
import { StatusRefresh } from '../../components/Refresh';
import { ErrorMessage, Loading } from '../../components/Status';
import { Trail } from '../../components/Trail';
import { forProjection, report } from '../../hookStatus';
import { both, useEscape, useResource } from '../../hooks';
import { revisitStatus, useLists, useStatus } from '../../model';
import { changeSetsPath, indexPath } from '../../routes';
import { useServer } from '../../server';
import type { HookDeclaration, Reference, Server, Status } from '../../types';

export function Hook() {
  const { params } = useRoute();
  const server = useServer();
  const name = params.name ?? '';
  const key = `${server.id}/${name}`;
  const visited = useSignal<string | undefined>(undefined);
  useEffect(() => {
    let current = true;
    revisitStatus(server.id).then(() => {
      if (current) visited.value = key;
    });
    return () => {
      current = false;
    };
  }, [key]);
  const read = both(
    both(
      useResource(() => getHook(server.id, name), key),
      useStatus(server.id),
    ),
    useLists(server.id),
  );
  const resource: typeof read = visited.value === key ? read : { status: 'loading' };
  const description = resource.status === 'ready' ? resource.data[0][0].description : null;
  useEscape(indexPath(server.id, 'hooks'));
  return (
    <>
      <Trail server={server} kind="hooks" crumbs={[{ label: name }]} />
      <header class="page-header">
        <div>
          <h1 class="mono">{name}</h1>
          {description && <p class="description">{description}</p>}
        </div>
        <div class="aside">
          <StatusRefresh server={server} />
        </div>
      </header>
      {resource.status === 'loading' && <Loading />}
      {resource.status === 'error' && <ErrorMessage error={resource.error} />}
      {resource.status === 'ready' && <Declaration server={server} declaration={resource.data[0][0]} status={resource.data[0][1]} projections={resource.data[1].projections} />}
    </>
  );
}

type Props = { server: Server; declaration: HookDeclaration; status: Status; projections: Reference[] };

function Declaration({ server, declaration, status, projections }: Props) {
  const hook = status.hooks.find(({ name }) => name === declaration.name);
  const covered = declaration.projection ? [declaration.projection] : projections;
  const delivered = (hook?.deliveries ?? []).map(({ projection }) => projection).filter((projection) => !covered.some(same(projection)));
  const rows = [...covered, ...delivered].map((projection) => ({
    key: `${projection.name} v${projection.version}`,
    report: report(forProjection(hook, projection), status),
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
      </dl>
      <section aria-labelledby="notifications">
        <h2 id="notifications">Notifications</h2>
        <HookStatusTable server={server.name} columns={['Projection']} rows={rows} polling={status.polling} />
      </section>
    </div>
  );
}

function Projection({ server, projection: { name, version }, listed }: { server: string; projection: Reference; listed: boolean }) {
  const versioned = (
    <>
      {name} <span class="version">v{version}</span>
    </>
  );
  return listed ? (
    <a class="ref" href={changeSetsPath(server, name, version)}>
      {versioned}
    </a>
  ) : (
    versioned
  );
}

function same({ name, version }: Reference) {
  return (other: Reference) => other.name === name && other.version === version;
}
