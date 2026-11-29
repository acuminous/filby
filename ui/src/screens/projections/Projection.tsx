import { useRoute } from 'preact-iso';

import { getEntity } from '../../api/entities';
import { ApiError } from '../../api/http';
import { getChangeSets, getProjection } from '../../api/projections';
import { ErrorMessage, Loading } from '../../components/Status';
import { Trail } from '../../components/Trail';
import { VersionSwitcher } from '../../components/VersionSwitcher';
import { Warning } from '../../components/Warning';
import { troubled } from '../../hookStatus';
import { both, useEscape, useResource } from '../../hooks';
import { useLists, useStatus, versionsOf } from '../../model';
import { resolveChangeSet } from '../../resolveChangeSet';
import { PROJECTION_TABS, type ProjectionTab, indexPath, parseVersion, projectionPath } from '../../routes';
import { useServer } from '../../server';
import type { Server } from '../../types';
import { Design } from './Design';
import { Hooks, covering } from './Hooks';
import { Timeline } from './Timeline';

const LABELS: Record<ProjectionTab, string> = { timeline: 'Timeline', design: 'Design', hooks: 'Hooks' };

export function Projection() {
  const { params } = useRoute();
  const server = useServer();
  const version = parseVersion(params.version ?? '');
  const tab = PROJECTION_TABS.find((candidate) => candidate === (params.tab ?? 'timeline'));
  useEscape(indexPath(server.id, 'projections'));
  if (version === undefined || !tab) return <ErrorMessage error={new ApiError(404, `No screen for ${location.pathname}`)} />;
  return <Page server={server} name={params.name ?? ''} version={version} tab={tab} />;
}

type PageProps = { server: Server; name: string; version: number; tab: ProjectionTab };

function Page({ server, name, version, tab }: PageProps) {
  const key = `${server.id}/${name}/${version}`;
  const lists = useLists(server.id);
  const delivery = both(lists, useStatus(server.id));
  const changeSets = useResource(() => getChangeSets(server.id, name, version), key);
  const design = both(
    useResource(() => loadDesign(server.id, name, version), key),
    changeSets,
  );
  const projections = lists.status === 'ready' ? lists.data.projections : [];
  const description = projections.find((projection) => projection.name === name && projection.version === version)?.description;
  const hooks = delivery.status === 'ready' ? covering(delivery.data[0].hooks, delivery.data[1], { name, version }) : undefined;
  const counts: Record<ProjectionTab, number | undefined> = { timeline: changeSets.status === 'ready' ? changeSets.data.length : undefined, design: undefined, hooks: hooks?.length };
  return (
    <>
      <Trail server={server} kind="projections" crumbs={[{ label: `${name} v${version}` }]} />
      <header class="page-header tabbed">
        <div>
          <div class="title">
            <h1>{name}</h1>
            <VersionSwitcher version={version} versions={versionsOf(projections, name)} href={(other) => projectionPath(server.id, name, other, tab)} />
          </div>
          {description && <p class="description">{description}</p>}
        </div>
      </header>
      <nav class="tabstrip" aria-label="Projection">
        {PROJECTION_TABS.map((candidate) => (
          <a key={candidate} href={projectionPath(server.id, name, version, candidate)} aria-current={candidate === tab ? 'page' : undefined}>
            {LABELS[candidate]}
            {candidate === 'hooks' && hooks?.some(({ report }) => troubled(report.state)) ? <Warning kind="gave-up" label="A hook is failing" /> : counts[candidate] !== undefined && <span class="count">{counts[candidate]}</span>}
          </a>
        ))}
      </nav>
      {tab === 'timeline' && (
        <>
          {changeSets.status === 'loading' && <Loading />}
          {changeSets.status === 'error' && <ErrorMessage error={changeSets.error} />}
          {changeSets.status === 'ready' && <Timeline server={server} name={name} version={version} changeSets={changeSets.data} />}
        </>
      )}
      {tab === 'design' && (
        <>
          {design.status === 'loading' && <Loading />}
          {design.status === 'error' && <ErrorMessage error={design.error} />}
          {design.status === 'ready' && <Design server={server.id} {...design.data[0]} live={resolveChangeSet(design.data[1], new Date())} />}
        </>
      )}
      {tab === 'hooks' && (
        <>
          {delivery.status === 'loading' && <Loading />}
          {delivery.status === 'error' && <ErrorMessage error={delivery.error} />}
          {hooks && <Hooks server={server.name} hooks={hooks} />}
        </>
      )}
    </>
  );
}

async function loadDesign(server: string, name: string, version: number) {
  const declaration = await getProjection(server, name, version);
  const entities = declaration.root ? await Promise.all(declaration.dependencies.map((entity) => getEntity(server, entity.name, entity.version))) : [];
  return { declaration, entities };
}
